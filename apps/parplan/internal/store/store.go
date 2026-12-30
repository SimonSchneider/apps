// Package store holds all persistent state. Users, sessions, sharing and synced
// entities work as in the other apps, see internal/platform/store.
package store

import (
	"embed"

	"github.com/simonschneider/apps/apps/parplan/internal/schema"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

//go:embed migrations/*.sql
var migrations embed.FS

var types = schema.Types

// Store is safe for concurrent use.
type Store struct{ *platform.Store }

// Open opens the database file, creating or migrating it as needed.
func Open(path string) (*Store, error) {
	s, err := platform.Open(path, types, migrations, nil)
	if err != nil {
		return nil, err
	}
	return &Store{s}, nil
}
