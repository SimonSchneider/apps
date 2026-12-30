//go:build !js

// Package command is the command line that all apps have.
package command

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

	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/database"
)

// App is what differs between the apps.
type App struct {
	Env config.Env
	// Start opens the database and begins the work in the background, which ends
	// with ctx. close waits for that, and then closes the database.
	Start func(ctx context.Context) (cfg config.Config, handler http.Handler, close func(), err error)
	// Recover makes a link for someone who lost their passkeys, and returns what
	// to say about it.
	Recover func(ctx context.Context, who string) (string, error)
	// Backup copies the database, also while a server is using it. Without it,
	// that's all there is to it.
	Backup func(ctx context.Context, path, to string) error
}

// Main does what the command line says.
func Main(a App) {
	var err error
	switch args := os.Args[1:]; {
	case len(args) == 0:
		err = a.serve()
	case len(args) == 1 && args[0] == "healthcheck":
		err = a.healthcheck()
	case len(args) == 2 && args[0] == "backup":
		backup := a.Backup
		if backup == nil {
			backup = func(ctx context.Context, path, to string) error { return database.Backup(ctx, path, to) }
		}
		err = backup(context.Background(), a.Env.DatabasePath(), args[1])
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
	cfg, handler, closeApp, err := a.Start(ctx)
	if err != nil {
		return err
	}
	defer func() { stop(); closeApp() }()
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           handler,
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
	text, err := a.Recover(context.Background(), who)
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
