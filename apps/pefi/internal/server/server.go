// Package server is the HTTP interface, see internal/platform/server.
package server

import (
	"context"
	"io/fs"
	"net/http"
	"net/url"

	"github.com/simonschneider/apps/apps/pefi/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/server"
)

// What the web app reads straight from others, and keeps on the device.
const (
	// taxTables is Skatteverket's open data.
	taxTables = "https://skatteverket.entryscape.net"
	// exchangeRates is Frankfurter, which has the rates of the European Central Bank.
	exchangeRates = "https://api.frankfurter.dev"
)

// policy says what the web app may load from elsewhere. Its Web Worker, for
// the forecast, runs from the page's own copy of its script, which is a blob.
const policy = "connect-src 'self' " + taxTables + " " + exchangeRates + "; img-src 'self' data:; worker-src 'self' blob:"

// New builds the handler. Live update connections end when done is cancelled,
// so that they don't hold up a shutdown.
func New(done context.Context, st *store.Store, a *auth.Auth, publicURL *url.URL, webApp fs.FS) (http.Handler, error) {
	s := server.New(done, st.Store, a)
	s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token, nil) })
	return s.Handler(publicURL, webApp, policy)
}
