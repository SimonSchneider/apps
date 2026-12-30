//go:build !js

// Package database opens an app's SQLite database: a file, or on Cloudflare the
// one of the Durable Object that runs the program.
package database

import (
	"database/sql"
	"fmt"
	"net/url"

	_ "modernc.org/sqlite"
)

// Open opens a database file, and creates it if needed.
func Open(path string) (*sql.DB, error) {
	q := url.Values{}
	// Every transaction may write, and taking the lock up front is what makes
	// sequence numbers become visible in order.
	q.Set("_txlock", "immediate")
	for _, p := range []string{"busy_timeout(10000)", "journal_mode(WAL)", "synchronous(NORMAL)", "foreign_keys(ON)"} {
		q.Add("_pragma", p)
	}
	return sql.Open("sqlite", (&url.URL{Scheme: "file", Opaque: (&url.URL{Path: path}).EscapedPath(), RawQuery: q.Encode()}).String())
}

// SchemaVersion is how many of the app's migrations have run.
func SchemaVersion(tx *sql.Tx) (version int, err error) {
	err = tx.QueryRow(`PRAGMA user_version`).Scan(&version)
	return version, err
}

// SetSchemaVersion is for after a migration.
func SetSchemaVersion(tx *sql.Tx, version int) error {
	_, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, version))
	return err
}
