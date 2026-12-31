// Command app is a small app for the tests in the folder above, which has
// everything that apps share and nothing else. Whatever replaces the server has
// to come with such an app too.
package main

import (
	"context"
	"io/fs"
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

// webApp is the web app that it serves: three files, until a test of what
// browsers do with a real one puts that in their place.
var webApp atomic.Pointer[fstest.MapFS]

func init() {
	webApp.Store(&fstest.MapFS{
		"index.html":           {Data: []byte("<title>app</title>")},
		"assets/app-1.js":      {Data: []byte("js")},
		"manifest.webmanifest": {Data: []byte("{}")},
	})
}

// served is the web app of the moment, as a new one can come at any time.
type served struct{}

func (served) Open(name string) (fs.File, error) { return webApp.Load().Open(name) }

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

	// A new version of the web app, as text by file name.
	s.Mux.HandleFunc("PUT /test/web", func(w http.ResponseWriter, r *http.Request) {
		var texts map[string]string
		if err := server.ReadJSON(w, r, &texts); err != nil {
			server.WriteError(w, err)
			return
		}
		files := fstest.MapFS{}
		for name, text := range texts {
			files[name] = &fstest.MapFile{Data: []byte(text)}
		}
		webApp.Store(&files)
		w.WriteHeader(http.StatusNoContent)
	})

	// The policy of an app with a Web Worker, which runs from the page's copy of its script.
	handler, err := s.Handler(cfg.Auth.PublicURL, served{}, "img-src 'self'; worker-src 'self' blob:")
	return &run.Running{Config: cfg, Store: st, Handler: handler}, err
}
