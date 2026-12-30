package store_test

import (
	"path/filepath"
	"testing"

	"github.com/simonschneider/apps/internal/platform/platformtest"
)

func TestFindUsers(t *testing.T) {
	s, err := platformtest.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	f := platformtest.NewFixture(t, s)
	anna := f.User("Anna")
	f.User("Bert")
	for _, who := range []string{"anna", "ANNA@example.com", anna.User} {
		got, err := s.FindUsers(f.Context(), who)
		f.Must(err)
		if len(got) != 1 || got[0].ID != anna.User {
			t.Errorf("%s: got %+v", who, got)
		}
	}
}
