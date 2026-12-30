// Package app puts the parts of the server together, wherever it runs.
package app

import (
	"context"

	"github.com/simonschneider/apps/apps/chores/internal/auth"
	"github.com/simonschneider/apps/apps/chores/internal/server"
	"github.com/simonschneider/apps/apps/chores/internal/store"
	"github.com/simonschneider/apps/apps/chores/web"
	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/run"
)

// App is Chores.
var App = run.App{Env: env, Start: start}

var env = config.Env{App: "chores", Example: "https://chores.example.com"}

func start(done context.Context, _ func()) (*run.Running, error) {
	cfg, err := env.Load()
	if err != nil {
		return nil, err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return nil, err
	}
	handler, err := server.New(done, st, auth.New(cfg.Auth, st), cfg.Auth.PublicURL, web.Files())
	return &run.Running{Config: cfg, Store: st.Store, Handler: handler}, err
}
