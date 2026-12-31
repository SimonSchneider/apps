// Package store holds the state that all apps have: users, sessions, sharing and
// synced entities. An app's own store embeds it, and has the migrations that
// make the tables. See migrations/001_initial.sql in any of them.
package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"time"

	"github.com/simonschneider/apps/internal/platform/database"
	"github.com/simonschneider/apps/internal/platform/schema"
)

var (
	// ErrNotFound also covers things the user may not know exist.
	ErrNotFound = errors.New("not found")
	// ErrForbidden means the user can see the scope but lacks the role.
	ErrForbidden = errors.New("not allowed")
	// ErrLastOwner protects scopes from ending up without an owner.
	ErrLastOwner = errors.New("a scope needs at least one owner")
	// ErrInvalid is a request that makes no sense, whoever sends it.
	ErrInvalid = errors.New("invalid request")
)

// Store is safe for concurrent use.
type Store struct {
	DB    *sql.DB
	Now   func() time.Time
	Clock Clock

	types schema.Set
	// Whether scopes can be shared with households. The app's grants table then
	// has a column for them.
	households bool
}

// HasHouseholds reports whether scopes can be shared with households.
func (s *Store) HasHouseholds() bool { return s.households }

// Migration is a step that SQL can't do.
type Migration func(context.Context, *Store, *sql.Tx) error

// Open opens an app's database, see database.Open and New.
func Open(path string, types schema.Set, migrations fs.FS, inGo map[string]Migration) (*Store, error) {
	db, err := database.Open(path)
	if err != nil {
		return nil, err
	}
	s, err := New(db, types, migrations, inGo)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return s, nil
}

// New takes over a database, creating or migrating its tables as needed. The
// migrations are SQL files, which run in the order of their names. Those named
// in inGo are each followed by that function.
func New(db *sql.DB, types schema.Set, migrations fs.FS, inGo map[string]Migration) (*Store, error) {
	s := &Store{DB: db, Now: time.Now, types: types}
	_, s.households = types.Lookup(schema.HouseholdType)
	if err := s.migrate(migrations, inGo); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.DB.Close() }

// Ping reports whether the database is usable.
func (s *Store) Ping(ctx context.Context) error {
	var n int
	return s.DB.QueryRowContext(ctx, `SELECT seq FROM sync_state`).Scan(&n)
}

// migrate runs the migrations that the database hasn't had yet.
func (s *Store) migrate(migrations fs.FS, inGo map[string]Migration) error {
	files, err := fs.Glob(migrations, "migrations/*.sql") // sorted by name
	if err != nil {
		return err
	}
	return s.Tx(context.Background(), func(tx *sql.Tx) error {
		version, err := database.SchemaVersion(tx)
		if err != nil {
			return err
		}
		if version > len(files) {
			return fmt.Errorf("database version %d is newer than this program's %d", version, len(files))
		}
		for i, f := range files[version:] {
			script, err := fs.ReadFile(migrations, f)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(string(script)); err != nil {
				return fmt.Errorf("%s: %w", f, err)
			}
			if f := inGo[f]; f != nil {
				if err := f(context.Background(), s, tx); err != nil {
					return fmt.Errorf("%s: %w", files[version+i], err)
				}
			}
			if err := database.SetSchemaVersion(tx, version+i+1); err != nil {
				return err
			}
		}
		return nil
	})
}

// Tx runs f in a transaction, which only counts if f returns no error.
func (s *Store) Tx(ctx context.Context, f func(*sql.Tx) error) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := f(tx); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		// A request that was called off rolls its transaction back by itself, and
		// the commit only finds it gone. Say why, so that it isn't taken for a fault.
		if errors.Is(err, sql.ErrTxDone) && ctx.Err() != nil {
			return ctx.Err()
		}
		return err
	}
	return nil
}

// Collect runs a query and scans every row.
func Collect[T any](ctx context.Context, tx *sql.Tx, scan func(*sql.Rows, *T) error, query string, args ...any) ([]T, error) {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		var v T
		if err := scan(rows, &v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// ScanString is for Collect, with queries for one column.
func ScanString(r *sql.Rows, s *string) error { return r.Scan(s) }

// NewID returns an id that nothing else has.
func NewID() string { return rand.Text() }

// NewToken returns a secret and the hash to store in its place.
func NewToken() (token, hash string) {
	token = rand.Text() + rand.Text()
	return token, HashToken(token)
}

// HashToken returns what's stored in a token's place.
func HashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}
