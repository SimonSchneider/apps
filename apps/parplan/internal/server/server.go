// Package server is the HTTP interface, see internal/platform/server.
package server

import (
	"context"
	"io/fs"
	"net/http"
	"net/url"

	"github.com/simonschneider/apps/apps/parplan/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/server"
)

// taxTables is Skatteverket's open data, which the app reads directly. So the
// server never learns where anyone lives before they save it in a plan.
const taxTables = "https://skatteverket.entryscape.net"

// New builds the handler. Live update connections end when done is cancelled,
// so that they don't hold up a shutdown.
func New(done context.Context, st *store.Store, a *auth.Auth, publicURL *url.URL, webApp fs.FS) (http.Handler, error) {
	s := server.New(done, st.Store, a)
	s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token, nil) })
	return s.Handler(publicURL, webApp, "connect-src 'self' "+taxTables+"; img-src 'self' data:")
}
