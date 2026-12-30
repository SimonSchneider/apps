// Package auth signs people in to Parplan, see internal/platform/auth.
package auth

import (
	"github.com/simonschneider/apps/apps/parplan/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
)

var app = auth.App{
	ID: "parplan", Name: "Parplan",
	Texts: auth.Texts{
		Failed:         "Det gick inte att logga in",
		Back:           "Tillbaka till Parplan",
		Unreachable:    "Inloggningstjänsten går inte att nå just nu. Försök igen om en stund.",
		Wrong:          "Något gick fel.",
		Expired:        "Inloggningen tog för lång tid. Försök igen.",
		Refused:        "Inloggningstjänsten nekade inloggningen.",
		Incomplete:     "Inloggningen kunde inte slutföras.",
		Unnamed:        "Namnlös",
		UnknownPasskey: "Nyckeln är okänd här, eller så tog det för lång tid. Om du har tagit bort den från ditt konto kan du radera den från enheten också.",
		SetupCode:      "Fel startkod.",
		Late:           "Det tog för lång tid, eller så är länken redan använd. Försök igen.",
		LastPasskey:    "Det här är ditt enda sätt att logga in. Lägg till en annan nyckel först.",
		BadPasskey:     "Nyckeln gick inte att kontrollera. Försök igen.",
	},
}

// New does not contact the login provider, so the app can start before it does.
func New(cfg auth.Config, st *store.Store) *auth.Auth { return auth.New(app, cfg, st.Store) }
