// Package app puts the parts of the server together, wherever it runs.
package app

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/simonschneider/apps/apps/butterbean/internal/auth"
	"github.com/simonschneider/apps/apps/butterbean/internal/offers"
	"github.com/simonschneider/apps/apps/butterbean/internal/server"
	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/apps/butterbean/web"
	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/run"
)

// App is Butterbean.
var App = run.App{Env: env, Start: start}

var env = config.Env{App: "butterbean", Example: "https://food.example.com"}

func start(done context.Context, wake func()) (*run.Running, error) {
	cfg, err := env.Load()
	primat, primatErr := env.Secret("PRIMAT_KEY")
	on, offersErr := env.Switch("OFFERS", "on")
	if err := errors.Join(err, primatErr, offersErr); err != nil {
		return nil, err
	}
	var chains []offers.Source
	if on {
		chains = offers.Chains()
		if primat != "" {
			chains = append(chains, offers.PrimatChains(primat)...)
		}
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return nil, err
	}
	of := offers.New(st, offers.NewClient(nil), chains...)
	of.Asked = wake
	if on && primat != "" {
		of.ReadPrices(primat)
	}
	handler, err := server.New(done, st, auth.New(cfg.Auth, st), of, cfg.Auth.PublicURL, web.Files())
	return &run.Running{Config: cfg, Store: st.Store, Handler: handler, Work: work{st, of, on}}, err
}

// work reads offers and prices, and tidies up.
type work struct {
	store  *store.Store
	offers *offers.Service
	on     bool // whether to read offers
}

func (w work) Run(ctx context.Context) {
	go func() {
		day := time.NewTicker(24 * time.Hour)
		defer day.Stop()
		for {
			w.tidy(ctx)
			select {
			case <-day.C:
			case <-ctx.Done():
				return
			}
		}
	}()
	w.offers.Run(ctx)
}

func (w work) Step(ctx context.Context, tidy bool) time.Duration {
	if tidy {
		w.tidy(ctx)
	}
	switch {
	case !w.on:
		return 24 * time.Hour
	case w.offers.Step(ctx):
		return 0
	}
	return offers.CheckEvery
}

func (w work) tidy(ctx context.Context) {
	if err := w.store.DeleteUnusedPhotos(ctx); err != nil && ctx.Err() == nil {
		slog.Error("delete unused photos", "err", err)
	}
}
