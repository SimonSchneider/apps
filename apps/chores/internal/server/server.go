// Package server is the HTTP interface, see internal/platform/server.
package server

import (
	"context"
	"io/fs"
	"net/http"
	"net/url"

	"github.com/simonschneider/apps/apps/chores/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/server"
)

// New builds the handler. Live update connections end when done is cancelled,
// so that they don't hold up a shutdown.
func New(done context.Context, st *store.Store, a *auth.Auth, publicURL *url.URL, webApp fs.FS) (http.Handler, error) {
	s := server.New(done, st.Store, a)
	s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token, nil) })
	calendars(s, st)
	// The last part says what the web app may load from elsewhere.
	return s.Handler(publicURL, webApp, "img-src 'self' data:")
}
