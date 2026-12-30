// Package app puts the parts of the server together, wherever it runs.
package app

import (
	"context"
	"errors"
	"net/http"

	"github.com/simonschneider/apps/apps/butterbean/internal/auth"
	"github.com/simonschneider/apps/apps/butterbean/internal/offers"
	"github.com/simonschneider/apps/apps/butterbean/internal/server"
	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/apps/butterbean/web"
	"github.com/simonschneider/apps/internal/platform/config"
)

// Env is where the settings are.
var Env = config.Env{App: "butterbean", Example: "https://food.example.com"}

// Config is everything that can be set.
type Config struct {
	config.Config
	Chains []offers.Source
	Primat string // API key
}

// LoadConfig reads the settings from the environment.
func LoadConfig() (Config, error) {
	shared, err := Env.Load()
	c := Config{Config: shared}
	primat, primatErr := Env.Secret("PRIMAT_KEY")
	on, offersErr := Env.Switch("OFFERS", "on")
	if on {
		c.Chains, c.Primat = offers.Chains(), primat
		if primat != "" {
			c.Chains = append(c.Chains, offers.PrimatChains(primat)...)
		}
	}
	return c, errors.Join(err, primatErr, offersErr)
}

// New returns what handles requests, and what reads offers and prices. The
// caller has to keep the latter going. Live updates end with done.
func New(done context.Context, cfg Config, st *store.Store) (http.Handler, *offers.Service, error) {
	of := offers.New(st, offers.NewClient(nil), cfg.Chains...)
	if cfg.Primat != "" {
		of.ReadPrices(cfg.Primat)
	}
	handler, err := server.New(done, st, auth.New(cfg.Auth, st), of, cfg.Auth.PublicURL, web.Files())
	return handler, of, err
}
