// Package server is the HTTP interface, see internal/platform/server.
package server

import (
	"context"
	"io/fs"
	"net/http"

	"github.com/simonschneider/apps/apps/workout/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/server"
)

// New builds the handler. Live update connections end when done is cancelled,
// so that they don't hold up a shutdown.
func New(done context.Context, st *store.Store, a *auth.Auth, cfg auth.Config, webApp fs.FS) (http.Handler, error) {
	s := server.New(done, st.Store, a)
	s.AccountInvites()
	s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token) })

	// Where the app went before it had these screens itself. A phone that still
	// has that version goes on using it until it finds the new one.
	//
	// What it sends to /api/sync is answered with an error. It then keeps its
	// changes, and the new version brings them over.
	if cfg.Issuer == "" {
		s.Mux.Handle("GET /auth/login", http.RedirectHandler("/signin", http.StatusFound))
	}
	s.Mux.Handle("GET /auth/account", http.RedirectHandler("/account", http.StatusFound))
	return s.Handler(cfg.PublicURL, webApp, "connect-src 'self'; img-src 'self' data:")
}
