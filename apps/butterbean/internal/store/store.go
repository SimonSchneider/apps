// Package store holds all persistent state. Users, sessions, sharing and synced
// entities work as in the other apps, see internal/platform/store.
package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"

	"github.com/simonschneider/apps/apps/butterbean/internal/schema"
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
		// What SQL can't do for one is in a function that runs after its file.
		"migrations/004_plain_text.sql": func(ctx context.Context, s *platform.Store, tx *sql.Tx) error {
			return (&Store{s}).correctRecipeTexts(ctx, tx)
		},
	})
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return &Store{s}, nil
}
