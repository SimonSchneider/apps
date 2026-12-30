// Package auth signs people in to New app, see internal/platform/auth.
package auth

import (
	"github.com/simonschneider/apps/apps/newapp/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
)

var app = auth.App{
	ID: "newapp", Name: "New app",
	Texts: auth.Texts{
		Failed:         "Couldn’t sign in",
		Back:           "Back to New app",
		Unreachable:    "The login service can’t be reached right now. Try again in a moment.",
		Wrong:          "Something went wrong.",
		Expired:        "Signing in took too long. Try again.",
		Refused:        "The login service refused.",
		Incomplete:     "Signing in couldn’t be completed.",
		Unnamed:        "Unnamed",
		UnknownPasskey: "This passkey isn’t known here, or it took too long. If you removed it from your account, you can delete it from the device too.",
		SetupCode:      "Wrong setup code.",
		Late:           "That took too long, or the link was already used. Try again.",
		LastPasskey:    "This is your only way to sign in. Add another passkey first.",
		BadPasskey:     "The passkey couldn’t be checked. Try again.",
	},
}

// New does not contact the login provider, so the app can start before it does.
func New(cfg auth.Config, st *store.Store) *auth.Auth { return auth.New(app, cfg, st.Store) }
