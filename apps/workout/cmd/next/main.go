// Command next is the application with the new frontend, in one binary. It becomes
// cmd/workout when that replaces the old one.
package main

import (
	"context"
	"net/http"

	"github.com/simonschneider/apps/apps/workout/internal/app"
	"github.com/simonschneider/apps/apps/workout/internal/store"
	"github.com/simonschneider/apps/internal/platform/command"
	"github.com/simonschneider/apps/internal/platform/config"
)

func main() {
	command.Main(command.App{Env: app.Env, Start: start, Recover: recoverAccount})
}

func start(ctx context.Context) (config.Config, http.Handler, func(), error) {
	cfg, err := app.Load()
	if err != nil {
		return cfg, nil, nil, err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return cfg, nil, nil, err
	}
	handler, err := app.New(ctx, cfg, st)
	if err != nil {
		st.Close()
		return cfg, nil, nil, err
	}
	return cfg, handler, func() { st.Close() }, nil
}

func recoverAccount(ctx context.Context, who string) (string, error) {
	cfg, err := app.Load()
	if err != nil {
		return "", err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return "", err
	}
	defer st.Close()
	return app.Env.Recover(ctx, cfg, st.Store, who)
}
