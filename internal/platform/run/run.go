// Package run is an app's main program, wherever it runs: a server with a command
// line, or WebAssembly in a Durable Object.
package run

import (
	"context"
	"net/http"
	"time"

	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/store"
)

// App is what differs between the apps.
type App struct {
	Env config.Env
	// Start opens the database and puts together what handles requests. Live
	// updates end with done. The app calls wake when it has work in the background
	// that shouldn't wait.
	Start func(done context.Context, wake func()) (*Running, error)
}

// Running is an app that has started.
type Running struct {
	Config  config.Config
	Store   *store.Store
	Handler http.Handler
	Work    Work // nil if there's nothing to do in the background
}

// Work is what an app does in the background. Only one of these is used.
type Work interface {
	// Run works until ctx ends.
	Run(ctx context.Context)
	// Step does a small part of what there is to do, for when nothing may run for
	// long. It returns how long to wait before the next one, unless the app wakes
	// it. Once a day, tidy is set.
	Step(ctx context.Context, tidy bool) time.Duration
}
