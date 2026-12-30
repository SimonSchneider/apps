package store

import (
	"path/filepath"
	"testing"

	"github.com/simonschneider/apps/internal/platform/platformtest"
)

func TestTables(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	platformtest.CheckTables(t, s.Store, false)
}
