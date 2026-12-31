package server

import (
	"context"
	"io/fs"
	"net/http"
	"path/filepath"
	"testing"

	"github.com/simonschneider/apps/apps/pefi/internal/auth"
	"github.com/simonschneider/apps/apps/pefi/internal/store"
	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

// What every app does is tested in internal/platform/server. This is about
// whether it's put together right.
func TestServer(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	e := platformtest.Start(t, func(done context.Context, cfg signin.Config, webApp fs.FS) (http.Handler, error) {
		return New(done, st, auth.New(cfg, st), cfg.PublicURL, webApp)
	})
	anna := e.Login("Anna")
	res := anna.Sync(platformtest.Write("economy", "economy-aaa", "economy-aaa", "Home"))
	if len(res.Results) != 1 || res.Results[0] != platform.Accepted {
		t.Errorf("got %+v", res.Results)
	}
	var export platform.Export
	if status, body := e.Backup("/api/backup", anna.BackupToken(), &export); status != 200 || len(export.Entities) != 1 {
		t.Errorf("got %d %s", status, body)
	}
}
