// Package app puts the parts of the server together, wherever it runs.
package app

import (
	"context"
	"time"

	"github.com/simonschneider/apps/apps/workout/internal/auth"
	"github.com/simonschneider/apps/apps/workout/internal/server"
	"github.com/simonschneider/apps/apps/workout/internal/store"
	"github.com/simonschneider/apps/apps/workout/web"
	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/run"
)

// App is Workout.
var App = run.App{Env: env, Start: start}

var env = config.Env{App: "workout", Example: "https://workout.example.com"}

func start(done context.Context, _ func()) (*run.Running, error) {
	cfg, err := env.Load()
	if env.Get("SESSION_TTL", "") == "" {
		// Nobody should have to sign in at the gym.
		cfg.Auth.SessionTTL = 365 * 24 * time.Hour
	}
	if err != nil {
		return nil, err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return nil, err
	}
	if err := st.UseIssuer(done, cfg.Auth.Issuer); err != nil {
		return nil, err
	}
	handler, err := server.New(done, st, auth.New(cfg.Auth, st), cfg.Auth, web.Files())
	return &run.Running{Config: cfg, Store: st.Store, Handler: handler}, err
}
