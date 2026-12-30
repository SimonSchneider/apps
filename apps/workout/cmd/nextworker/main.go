//go:build js

// Command nextworker is the application as WebAssembly, for Cloudflare Workers.
// cloudflare/worker.js runs it in a Durable Object.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"syscall/js"

	"github.com/simonschneider/apps/apps/workout/internal/app"
	"github.com/simonschneider/apps/apps/workout/internal/store"
	"github.com/simonschneider/apps/internal/platform/worker"
)

func main() { worker.Run(js.Global().Get("workout"), start) }

func start() (http.Handler, worker.Work, error) {
	cfg, err := app.Load()
	if err != nil {
		return nil, nil, err
	}
	st, err := store.Open(cfg.DB)
	if err != nil {
		return nil, nil, err
	}
	ctx := context.Background()
	if who := os.Getenv("WORKOUT_RECOVER"); who != "" {
		// There's no command line, but only the owner can read the logs.
		if text, err := app.Env.Recover(ctx, cfg, st.Store, who); err != nil {
			slog.Error("WORKOUT_RECOVER", "err", err)
		} else {
			fmt.Println(text)
		}
	}
	handler, err := app.New(ctx, cfg, st)
	return handler, nil, err
}
