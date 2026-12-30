// Package app puts the parts of the server together, wherever it runs.
package app

import (
	"context"
	"net/http"

	"github.com/simonschneider/apps/apps/parplan/internal/auth"
	"github.com/simonschneider/apps/apps/parplan/internal/server"
	"github.com/simonschneider/apps/apps/parplan/internal/store"
	"github.com/simonschneider/apps/apps/parplan/web"
	"github.com/simonschneider/apps/internal/platform/config"
)

// Env is where the settings are.
var Env = config.Env{App: "parplan", Example: "https://plan.example.com"}

// New returns what handles requests. Live updates end with done.
func New(done context.Context, cfg config.Config, st *store.Store) (http.Handler, error) {
	return server.New(done, st, auth.New(cfg.Auth, st), cfg.Auth.PublicURL, web.Files())
}
