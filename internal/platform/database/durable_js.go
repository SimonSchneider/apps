// Package database opens an app's SQLite database: a file, or on Cloudflare the
// one of the Durable Object that runs the program.
package database

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"syscall/js"
)

// Durable is the object's only database. The app's cloudflare/worker.js offers
// host, with two functions for it: exec runs SQL, and begin starts a
// transaction. An app should read host once, at the start, which keeps programs
// apart that share a JavaScript environment.
func Durable(host js.Value) *sql.DB {
	db := sql.OpenDB(durable{host})
	// A transaction applies to everything that the object does meanwhile.
	db.SetMaxOpenConns(1)
	return db
}

// Open is like Durable, and gets the database ready for SchemaVersion.
func Open(host js.Value) (*sql.DB, error) {
	db := Durable(host)
	// PRAGMA user_version isn't available.
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT`); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// SchemaVersion is how many of the app's migrations have run.
func SchemaVersion(tx *sql.Tx) (version int, err error) {
	err = tx.QueryRow(`SELECT coalesce(max(version), 0) FROM schema_version`).Scan(&version)
	return version, err
}

// SetSchemaVersion is for after a migration.
func SetSchemaVersion(tx *sql.Tx, version int) error {
	_, err := tx.Exec(`INSERT INTO schema_version (version) VALUES (?)`, version)
	return err
}

// durable is a database/sql driver.
type durable struct{ host js.Value }

func (d durable) Connect(context.Context) (driver.Conn, error) { return &durableConn{d.host}, nil }
func (d durable) Driver() driver.Driver                        { return d }
func (d durable) Open(string) (driver.Conn, error)             { return &durableConn{d.host}, nil }

type durableConn struct{ host js.Value }

func (*durableConn) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("prepared statements aren't supported")
}
func (*durableConn) Close() error { return nil }
func (c *durableConn) Begin() (driver.Tx, error) {
	return c.BeginTx(context.Background(), driver.TxOptions{})
}

// BeginTx starts a transaction, which JavaScript keeps open until it's told how
// it ends.
func (c *durableConn) BeginTx(context.Context, driver.TxOptions) (driver.Tx, error) {
	started := make(chan js.Value, 1)
	tx := &durableTx{done: make(chan error, 1)}
	onStart := js.FuncOf(func(_ js.Value, args []js.Value) any { started <- args[0]; return nil })
	onEnd := js.FuncOf(func(js.Value, []js.Value) any { tx.done <- nil; return nil })
	onError := js.FuncOf(func(_ js.Value, args []js.Value) any { tx.done <- js.Error{Value: args[0]}; return nil })
	tx.release = func() { onStart.Release(); onEnd.Release(); onError.Release() }
	c.host.Call("begin", onStart).Call("then", onEnd, onError)
	select {
	case tx.end = <-started:
		return tx, nil
	case err := <-tx.done:
		tx.release()
		return nil, fmt.Errorf("begin: %w", err)
	}
}

type durableTx struct {
	end     js.Value
	done    chan error
	release func()
}

func (tx *durableTx) Commit() error   { return tx.finish(true) }
func (tx *durableTx) Rollback() error { return tx.finish(false) }

func (tx *durableTx) finish(commit bool) error {
	defer tx.release()
	tx.end.Invoke(commit)
	return <-tx.done
}

func (c *durableConn) QueryContext(_ context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	res, err := c.exec(query, args)
	if err != nil {
		return nil, err
	}
	rows := &durableRows{values: res.Get("rows"), columns: make([]string, res.Get("columns").Length())}
	for i := range rows.columns {
		rows.columns[i] = res.Get("columns").Index(i).String()
	}
	return rows, nil
}

func (c *durableConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	if _, err := c.exec(query, args); err != nil {
		return nil, err
	}
	res, err := c.exec(`SELECT changes()`, nil)
	if err != nil {
		return nil, err
	}
	return driver.RowsAffected(res.Get("rows").Index(0).Index(0).Int()), nil
}

var comment = regexp.MustCompile(`(?m)^\s*--.*$`)

func (c *durableConn) exec(query string, args []driver.NamedValue) (res js.Value, err error) {
	if strings.TrimSpace(comment.ReplaceAllString(query, "")) == "" {
		query = `SELECT 1` // a migration that's all in Go; comments alone are refused
	}
	in := []any{query}
	for _, arg := range args {
		switch v := arg.Value.(type) {
		case bool:
			if v {
				in = append(in, 1)
			} else {
				in = append(in, 0)
			}
		case int64:
			if v > 1<<53 || v < -1<<53 {
				return res, fmt.Errorf("%d is too large for JavaScript", v)
			}
			in = append(in, float64(v))
		case []byte:
			bytes := js.Global().Get("Uint8Array").New(len(v))
			js.CopyBytesToJS(bytes, v)
			in = append(in, bytes)
		case nil, float64, string:
			in = append(in, v)
		default:
			return res, fmt.Errorf("can't store a %T", v)
		}
	}
	defer func() { // is how exceptions arrive
		switch r := recover().(type) {
		case nil:
		case js.Error:
			err = r
		default:
			panic(r)
		}
	}()
	return c.host.Call("exec", in...), nil
}

type durableRows struct {
	columns []string
	values  js.Value
	next    int
}

func (r *durableRows) Columns() []string { return r.columns }
func (r *durableRows) Close() error      { return nil }

func (r *durableRows) Next(dest []driver.Value) error {
	if r.next == r.values.Length() {
		return io.EOF
	}
	row := r.values.Index(r.next)
	r.next++
	for i := range dest {
		switch v := row.Index(i); v.Type() {
		case js.TypeNull:
			dest[i] = nil
		case js.TypeString:
			dest[i] = v.String()
		case js.TypeNumber: // which doesn't say if it was an integer
			if f := v.Float(); f == float64(int64(f)) {
				dest[i] = int64(f)
			} else {
				dest[i] = f
			}
		case js.TypeObject:
			bytes := js.Global().Get("Uint8Array").New(v)
			b := make([]byte, bytes.Length())
			js.CopyBytesToGo(b, bytes)
			dest[i] = b
		default:
			return fmt.Errorf("unexpected %s from the database", v.Type())
		}
	}
	return nil
}
