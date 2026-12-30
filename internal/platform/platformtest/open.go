//go:build !js

package platformtest

import (
	"database/sql"

	"github.com/simonschneider/apps/internal/platform/database"
)

func openDB(path string) (*sql.DB, error) { return database.Open(path) }
