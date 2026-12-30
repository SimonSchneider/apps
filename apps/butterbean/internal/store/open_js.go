package store

import (
	"database/sql"
	"syscall/js"

	"github.com/simonschneider/apps/internal/platform/database"
)

// From cloudflare/worker.js, read at the start.
var host = js.Global().Get("butterbean")

// openDB opens the Durable Object's only database, whatever the path.
func openDB(string) (*sql.DB, error) { return database.Open(host) }
