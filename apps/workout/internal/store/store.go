// Package store holds all persistent state. Users, sessions and synced entities
// work as in the other apps, see internal/platform/store.
package store

import (
	"embed"
	"fmt"

	"github.com/simonschneider/apps/apps/workout/internal/schema"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

//go:embed migrations/*.sql
var migrations embed.FS

var types = schema.Types

// Store is safe for concurrent use.
type Store struct{ *platform.Store }

// Open opens the database file, creating or migrating it as needed.
func Open(path string) (*Store, error) {
	db, err := openDB(path)
	if err != nil {
		return nil, err
	}
	s, err := platform.New(db, types, migrations, map[string]platform.Migration{
		"migrations/001_before.sql":      putAside,
		"migrations/002_initial.sql":     copyFromBefore,
		"migrations/003_drop_before.sql": dropBefore,
	})
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return &Store{s}, nil
}
