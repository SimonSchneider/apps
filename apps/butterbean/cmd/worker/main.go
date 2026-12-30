//go:build js

// Command worker is the application as WebAssembly, for Cloudflare Workers.
// cloudflare/worker.js runs it in a Durable Object.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"syscall/js"
	"time"

	"github.com/simonschneider/apps/apps/butterbean/internal/app"
	"github.com/simonschneider/apps/apps/butterbean/internal/offers"
	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/internal/platform/worker"
)

func main() {
	host := js.Global().Get("butterbean")
	worker.Run(host, func() (http.Handler, worker.Work, error) { return start(func() { host.Call("wake") }) })
}

// start returns what answers requests and what works in the background. The
// latter does a small part of what there is to do, and returns how long to wait
// before the next one. Before that, wake asks for it.
func start(wake func()) (http.Handler, worker.Work, error) {
	cfg, err := app.LoadConfig()
	if err != nil {
		return nil, nil, err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return nil, nil, err
	}
	ctx := context.Background()
	handler, of, err := app.New(ctx, cfg, st)
	if err != nil {
		return nil, nil, err
	}
	of.Asked = wake
	if who := os.Getenv("BUTTERBEAN_RECOVER"); who != "" {
		// There's no command line, but only the owner can read the logs.
		if text, err := app.Env.Recover(ctx, cfg.Config, st.Store, who); err != nil {
			slog.Error("BUTTERBEAN_RECOVER", "err", err)
		} else {
			fmt.Println(text)
		}
	}
	return handler, func(tidy bool) time.Duration {
		if tidy {
			if err := st.DeleteUnusedPhotos(ctx); err != nil {
				slog.Error("delete unused photos", "err", err)
			}
		}
		switch {
		case len(cfg.Chains) == 0:
			return 24 * time.Hour
		case of.Step(ctx):
			return 0
		}
		return offers.CheckEvery
	}, nil
}
