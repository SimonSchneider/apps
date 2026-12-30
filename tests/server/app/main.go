// Command app is a small app for the tests in the folder above, which has
// everything that apps share and nothing else. Whatever replaces the server has
// to come with such an app too.
package main

import (
	"context"
	"net/http"
	"sync/atomic"
	"testing/fstest"
	"time"

	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	"github.com/simonschneider/apps/internal/platform/run"
	"github.com/simonschneider/apps/internal/platform/server"
)

var env = config.Env{App: "test", Example: "https://test.example.com"}

var webApp = fstest.MapFS{
	"index.html":           {Data: []byte("<title>app</title>")},
	"assets/app-1.js":      {Data: []byte("js")},
	"manifest.webmanifest": {Data: []byte("{}")},
}

func main() { run.Main(run.App{Env: env, Start: start}) }

func start(done context.Context, _ func()) (*run.Running, error) {
	cfg, err := env.Load()
	if err != nil {
		return nil, err
	}
	st, err := platformtest.Open(cfg.DB)
	if err != nil {
		return nil, err
	}
	s := server.New(done, st, auth.New(platformtest.App, cfg.Auth, st))
	s.AccountInvites()
	s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token, nil) })

	// Tests of what expires move the clock ahead, instead of waiting for days.
	var ahead atomic.Int64
	st.Now = func() time.Time { return time.Now().Add(time.Duration(ahead.Load())) }
	s.Mux.HandleFunc("POST /test/clock", func(w http.ResponseWriter, r *http.Request) {
		var by struct{ Seconds float64 }
		if err := server.ReadJSON(w, r, &by); err != nil {
			server.WriteError(w, err)
			return
		}
		ahead.Store(int64(by.Seconds * float64(time.Second)))
		w.WriteHeader(http.StatusNoContent)
	})

	handler, err := s.Handler(cfg.Auth.PublicURL, webApp, "img-src 'self'")
	return &run.Running{Config: cfg, Store: st, Handler: handler}, err
}
