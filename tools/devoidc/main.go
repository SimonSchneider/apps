// Command devoidc runs a login provider for local development and the browser
// tests. It lets anyone sign in as anyone: never expose it.
package main

import (
	"flag"
	"log"
	"net/http"

	"github.com/simonschneider/apps/internal/platform/oidctest"
)

func main() {
	addr := flag.String("addr", "localhost:9096", "address to listen on")
	client := flag.String("client", "", "the only client that it knows, whose secret is dev-secret")
	flag.Parse()
	log.Printf("development login provider on http://%s", *addr)
	log.Fatal(http.ListenAndServe(*addr, oidctest.New("http://"+*addr, *client, "dev-secret")))
}
