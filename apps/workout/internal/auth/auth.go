// Package auth signs people in to Workout, see internal/platform/auth.
package auth

import (
	"github.com/simonschneider/apps/apps/workout/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
)

var app = auth.App{
	ID: "workout", Name: "Workout",
	Texts: auth.Texts{
		Failed:         "Couldn’t sign you in",
		Back:           "Back to Workout",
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

// New does not contact the login provider, so the app can start before it does.
func New(cfg auth.Config, st *store.Store) *auth.Auth { return auth.New(app, cfg, st.Store) }
