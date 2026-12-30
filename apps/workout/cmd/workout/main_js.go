package main

// The server as WebAssembly, for Cloudflare Workers. cloudflare/worker.js runs
// it in a Durable Object.

import (
	"context"
	"log"
	"net/http"
	"os"
	"syscall/js"

	workout "github.com/simonschneider/apps/apps/workout"
	"github.com/simonschneider/apps/internal/platform/worker"
)

func main() { worker.Run(js.Global().Get("workout"), start) }

func start() (http.Handler, worker.Work, error) {
	a, _, err := openApp("")
	if err != nil {
		return nil, nil, err
	}
	if who := os.Getenv("WORKOUT_RECOVER"); who != "" {
		// There is no command line, but only the owner can read the logs.
		if text, err := a.recover(context.Background(), who); err != nil {
			log.Printf("WORKOUT_RECOVER: %v", err)
		} else {
			log.Print(text)
		}
	}
	return a.handler(workout.Web), nil, nil
}
