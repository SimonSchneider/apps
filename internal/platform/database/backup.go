//go:build !js

package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
)

// Backup copies the database file at path to another, replacing that. It may
// run while a server uses the database. The statements run on the copy, before
// it replaces an earlier one.
func Backup(ctx context.Context, path, to string, statements ...string) error {
	if _, err := os.Stat(path); err != nil {
		return err // or SQLite would make a new, empty database
	}
	for _, suffix := range []string{"-wal", "-shm"} {
		if filepath.Clean(to) == filepath.Clean(path)+suffix {
			return fmt.Errorf("%s belongs to the database itself", to)
		}
	}
	if old, err := os.Stat(to); err == nil && !old.Mode().IsRegular() {
		return fmt.Errorf("%s is not a regular file", to)
	}
	if a, err := os.Stat(to); err == nil {
		if b, err := os.Stat(path); err == nil && os.SameFile(a, b) {
			return errors.New("the backup can't replace the database itself")
		}
	}
	q := url.Values{"_pragma": {"busy_timeout(10000)"}}
	db, err := sql.Open("sqlite", (&url.URL{Scheme: "file", Opaque: (&url.URL{Path: path}).EscapedPath(), RawQuery: q.Encode()}).String())
	if err != nil {
		return err
	}
	defer db.Close()

	// The old backup stays until the new one is complete.
	dir, err := os.MkdirTemp(filepath.Dir(to), ".backup-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	tmp := filepath.Join(dir, "backup.db")
	if _, err := db.ExecContext(ctx, `VACUUM INTO ?`, tmp); err != nil {
		return fmt.Errorf("copy the database: %w", err)
	}
	if err := change(ctx, tmp, statements); err != nil {
		return fmt.Errorf("finish the copy: %w", err)
	}
	f, err := os.OpenFile(tmp, os.O_RDWR, 0)
	if err != nil {
		return err
	}
	err = errors.Join(f.Chmod(0o600), f.Sync(), f.Close())
	if err != nil {
		return err
	}
	return os.Rename(tmp, to)
}

// change runs statements on a database that nothing else uses.
func change(ctx context.Context, path string, statements []string) error {
	if len(statements) == 0 {
		return nil
	}
	db, err := sql.Open("sqlite", (&url.URL{Scheme: "file", Opaque: (&url.URL{Path: path}).EscapedPath()}).String())
	if err != nil {
		return err
	}
	for _, s := range statements {
		if _, err := db.ExecContext(ctx, s); err != nil {
			return errors.Join(err, db.Close())
		}
	}
	return db.Close()
}
