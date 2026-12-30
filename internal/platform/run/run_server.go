//go:build !js

package run

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/simonschneider/apps/internal/platform/database"
)

// Main does what the command line says.
func Main(a App) {
	var err error
	switch args := os.Args[1:]; {
	case len(args) == 0:
		err = a.serve()
	case len(args) == 1 && args[0] == "healthcheck":
		err = a.healthcheck()
	case len(args) == 2 && args[0] == "backup":
		err = database.Backup(context.Background(), a.Env.DatabasePath(), args[1])
	case len(args) == 2 && args[0] == "recover":
		err = a.recover(args[1])
	default:
		fmt.Fprintf(os.Stderr, "usage: %s [healthcheck | backup FILE | recover NAME]\n\nSettings are read from the environment, see the README.\n", a.Env.App)
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, a.Env.App+":", err)
		os.Exit(1)
	}
}

func (a App) serve() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	app, err := a.Start(ctx, func() {})
	if err != nil {
		return err
	}
	defer app.Store.Close()
	if app.Work != nil {
		done := make(chan struct{})
		go func() { app.Work.Run(ctx); close(done) }()
		defer func() { stop(); <-done }()
	}
	cfg := app.Config
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           app.Handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       time.Minute,
		IdleTimeout:       2 * time.Minute,
		// No WriteTimeout: live update connections stay open.
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.ListenAndServe() }()
	slog.Info(a.Env.App+" is running", "addr", cfg.Addr, "url", cfg.Auth.PublicURL.String(), "db", cfg.DB)
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdown)
}

// recover also works while a server is using the database.
func (a App) recover(who string) error {
	if _, err := os.Stat(a.Env.DatabasePath()); err != nil {
		return err // or this would make a new, empty database
	}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	app, err := a.Start(ctx, func() {})
	if err != nil {
		return err
	}
	defer app.Store.Close()
	text, err := a.Env.Recover(ctx, app.Config, app.Store, who)
	if err == nil {
		fmt.Println(text)
	}
	return err
}

// healthcheck asks a running server on this machine how it is doing. The
// Docker image has no other tool that could.
func (a App) healthcheck() error {
	_, port, err := net.SplitHostPort(a.Env.Address())
	if err != nil {
		return err
	}
	client := &http.Client{Timeout: 5 * time.Second}
	res, err := client.Get("http://" + net.JoinHostPort("127.0.0.1", port) + "/healthz")
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return errors.New(res.Status)
	}
	return nil
}
