// Package auth signs people in to Butterbean, see internal/platform/auth. It
// also lets in AI agents, for people who allow them.
package auth

import (
	"net/http"
	"net/url"

	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
)

var app = auth.App{
	ID: "butterbean", Name: "Butterbean",
	Texts: auth.Texts{
		Failed:         "Couldn’t sign you in",
		Back:           "Back to Butterbean",
		Unreachable:    "The login provider can't be reached right now. Try again in a moment.",
		Wrong:          "Something went wrong.",
		Expired:        "This login attempt has expired.",
		Refused:        "The login provider turned down the request.",
		Incomplete:     "The login could not be completed.",
		Unnamed:        "Unnamed",
		UnknownPasskey: "This passkey isn’t known here, or it took too long. If you removed it from your account, delete it from this device too.",
		SetupCode:      "That isn’t the setup code.",
		Late:           "This took too long, or the link was already used. Try again.",
		LastPasskey:    "This is your only way to sign in. Add another passkey first.",
		BadPasskey:     "That passkey couldn’t be checked. Try again.",
	},
}

// Auth serves the /auth/ routes and authenticates requests.
type Auth struct {
	*auth.Auth
	store     *store.Store
	publicURL *url.URL
}

// New does not contact the login provider, so the app can start before it does.
func New(cfg auth.Config, st *store.Store) *Auth {
	return &Auth{Auth: auth.New(app, cfg, st.Store), store: st, publicURL: cfg.PublicURL}
}

// Register adds the /auth/ routes, and those for agents.
func (a *Auth) Register(mux *http.ServeMux) {
	a.Auth.Register(mux)
	a.registerAgents(mux)
}
