package platformtest

import (
	"database/sql"
	"syscall/js"

	"github.com/simonschneider/apps/internal/platform/database"
)

// These tests don't run on Cloudflare, but they're checked with the rest.
func openDB(string) (*sql.DB, error) { return database.Open(js.Global().Get("test")) }
