package server

import (
	"context"
	"io"
	"io/fs"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/simonschneider/apps/apps/butterbean/internal/auth"
	"github.com/simonschneider/apps/apps/butterbean/internal/offers"
	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/apps/butterbean/internal/webimport"
	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	"github.com/simonschneider/apps/internal/platform/server"
)

type env struct {
	*platformtest.Env
	store *store.Store
}

func newEnv(t *testing.T) *env {
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return &env{store: st, Env: platformtest.Start(t, func(done context.Context, cfg signin.Config, webApp fs.FS) (http.Handler, error) {
		return New(done, st, auth.New(cfg, st), offers.New(st, offers.NewClient(nil)), cfg.PublicURL, webApp)
	})}
}

func TestPicturesFromStoresAreAllowed(t *testing.T) {
	res, err := http.Get(newEnv(t).URL)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if policy := res.Header.Get("Content-Security-Policy"); !strings.Contains(policy, "default-src 'self'; img-src 'self' data: blob: https://") {
		t.Errorf("unexpected content security policy %q", policy)
	}
}

func TestImportStaysOutOfTheServersNetwork(t *testing.T) {
	e := newEnv(t)
	body := map[string]string{"url": e.URL + "/healthz"}
	e.Anonymous().Call("POST", "/api/import", body, 401, nil)
	var res server.Error
	e.Login("anna").Call("POST", "/api/import", body, 422, &res)
	if res.Message != webimport.ErrUnreachable.Error() {
		t.Error(res.Message)
	}
}

func TestPhotos(t *testing.T) {
	e := newEnv(t)
	anna := e.Login("anna")
	send := func(c *platformtest.Client, method, path, body string) (*http.Response, string) {
		req, _ := http.NewRequest(method, e.URL+path, strings.NewReader(body))
		res, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res, string(b)
	}
	png := "\x89PNG\r\n\x1a\n and so on"
	for _, tt := range []struct {
		c          *platformtest.Client
		path, body string
		want       int
	}{
		{e.Anonymous(), "/api/photos/photo-0001", png, 401},
		{anna, "/api/photos/photo-0001", png, 204},
		{anna, "/api/photos/photo-0001", png, 204},
		{anna, "/api/photos/photo-0002", "<svg onload=alert(1)>", 400},
		{anna, "/api/photos/photo-0002", png + strings.Repeat("x", maxPhoto), 400},
	} {
		if res, body := send(tt.c, "PUT", tt.path, tt.body); res.StatusCode != tt.want {
			t.Errorf("PUT %s: %s %s, want %d", tt.path, res.Status, body, tt.want)
		}
	}
	res, body := send(anna, "GET", "/api/photos/photo-0001", "")
	if body != png || res.Header.Get("Content-Type") != "image/png" || res.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("%q %v", body, res.Header)
	}
	if res, _ := send(e.Anonymous(), "GET", "/api/photos/photo-0001", ""); res.StatusCode != 401 {
		t.Error(res.Status)
	}
	if res, _ := send(anna, "GET", "/api/photos/photo-0002", ""); res.StatusCode != 404 {
		t.Error(res.Status)
	}
	anna.Call("POST", "/api/import/photo", map[string]string{"url": e.URL + "/x.png"}, 422, nil)
}
