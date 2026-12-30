// Command butterbean is the whole application in one binary.
package main

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/simonschneider/apps/apps/butterbean/internal/app"
	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/internal/platform/command"
	"github.com/simonschneider/apps/internal/platform/config"
)

func main() {
	command.Main(command.App{Env: app.Env, Start: start, Recover: recoverAccount})
}

func start(ctx context.Context) (config.Config, http.Handler, func(), error) {
	cfg, err := app.LoadConfig()
	if err != nil {
		return cfg.Config, nil, nil, err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return cfg.Config, nil, nil, err
	}
	handler, of, err := app.New(ctx, cfg, st)
	if err != nil {
		st.Close()
		return cfg.Config, nil, nil, err
	}
	go tidy(ctx, st)
	reading := make(chan struct{})
	go func() { of.Run(ctx); close(reading) }()
	return cfg.Config, handler, func() { <-reading; st.Close() }, nil
}

// tidy deletes what isn't needed any more, now and then once a day.
func tidy(ctx context.Context, st *store.Store) {
	day := time.NewTicker(24 * time.Hour)
	defer day.Stop()
	for {
		if err := st.DeleteUnusedPhotos(ctx); err != nil && ctx.Err() == nil {
			slog.Error("delete unused photos", "err", err)
		}
		select {
		case <-day.C:
		case <-ctx.Done():
			return
		}
	}
}

func recoverAccount(ctx context.Context, who string) (string, error) {
	cfg, err := app.LoadConfig()
	if err != nil {
		return "", err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return "", err
	}
	defer st.Close()
	return app.Env.Recover(ctx, cfg.Config, st.Store, who)
}
