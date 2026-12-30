// Command parplan is the whole application in one binary, or in WebAssembly for
// Cloudflare Workers.
package main

import (
	"github.com/simonschneider/apps/apps/parplan/internal/app"
	"github.com/simonschneider/apps/internal/platform/run"
)

func main() { run.Main(app.App) }
