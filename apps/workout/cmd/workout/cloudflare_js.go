package main

// What differs on Cloudflare: the database belongs to the Durable Object that
// runs this program.

import (
	"database/sql"
	"syscall/js"

	"github.com/simonschneider/apps/internal/platform/database"
)

// host is what cloudflare/worker.js offers. It's read once, at the start, which
// keeps programs apart that share a JavaScript environment.
var host = js.Global().Get("workout")

// Durable Objects take care of these themselves.
var settings []string

// connect opens the object's only database, whatever the path.
func connect(string) (*sql.DB, error) { return database.Durable(host), nil }
