//go:build !js

package main

// What differs from Cloudflare (cloudflare_js.go) when this runs as an
// ordinary program: the database is a file.

import (
	"context"
	"database/sql"

	"github.com/simonschneider/apps/internal/platform/database"
)

// Devices don't send again what the server confirmed, so that has to survive
// a power cut too.
var settings = []string{"PRAGMA synchronous = FULL"}

func connect(path string) (*sql.DB, error) { return database.Open(path) }

// backupDB copies the database, but leaves out the instance id. A server
// started on the copy makes a new one, so every device starts its sync over and
// sends the server whatever it logged after the backup was taken. With the old
// id, devices would take those records for already synced.
func backupDB(ctx context.Context, path, to string) error {
	return database.Backup(ctx, path, to, "DELETE FROM meta WHERE key = 'instance'")
}
