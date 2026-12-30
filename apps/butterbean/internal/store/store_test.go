package store

import (
	"path/filepath"
	"testing"

	"github.com/simonschneider/apps/internal/platform/platformtest"
)

type fixture struct {
	*platformtest.Fixture
	*Store
	path string
}

func newFixture(t *testing.T) *fixture {
	path := filepath.Join(t.TempDir(), "test 1.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{Fixture: platformtest.NewFixture(t, s.Store), Store: s, path: path}
	t.Cleanup(func() { f.Store.Close() })
	return f
}

func TestTables(t *testing.T) { platformtest.CheckTables(t, newFixture(t).Shared, true) }
