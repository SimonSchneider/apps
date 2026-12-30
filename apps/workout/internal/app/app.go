// Package app puts the parts of the server together, wherever it runs.
package app

import (
	"context"
	"net/http"
	"time"

	"github.com/simonschneider/apps/apps/workout/internal/auth"
	"github.com/simonschneider/apps/apps/workout/internal/server"
	"github.com/simonschneider/apps/apps/workout/internal/store"
	"github.com/simonschneider/apps/apps/workout/web"
	"github.com/simonschneider/apps/internal/platform/config"
)

// Env is where the settings are.
var Env = config.Env{App: "workout", Example: "https://workout.example.com"}

// Load reads the settings.
func Load() (config.Config, error) {
	cfg, err := Env.Load()
	if Env.Get("SESSION_TTL", "") == "" {
		// Nobody should have to sign in at the gym.
		cfg.Auth.SessionTTL = 365 * 24 * time.Hour
	}
	return cfg, err
}

// New returns what handles requests. Live updates end with done.
func New(done context.Context, cfg config.Config, st *store.Store) (http.Handler, error) {
	if err := st.UseIssuer(done, cfg.Auth.Issuer); err != nil {
		return nil, err
	}
	return server.New(done, st, auth.New(cfg.Auth, st), cfg.Auth, web.Files())
}
