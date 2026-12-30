package passkey_test

import (
	"net/url"
	"testing"

	"github.com/simonschneider/apps/internal/platform/passkey"
)

var site = passkey.Site{ID: "app.example.com", Origin: "https://app.example.com"}

func TestNewSite(t *testing.T) {
	for address, want := range map[string]passkey.Site{
		"https://app.example.com":      site,
		"https://app.example.com:443":  site,
		"https://app.example.com:8443": {ID: "app.example.com", Origin: "https://app.example.com:8443"},
		"http://localhost:8080":        {ID: "localhost", Origin: "http://localhost:8080"},
		"http://app.example.com":       {},
		"https://192.168.1.2":          {},
		"https://[::1]:8080":           {},
	} {
		u, err := url.Parse(address)
		if err != nil {
			t.Fatal(err)
		}
		got, err := passkey.NewSite(u)
		if got != want || (err == nil) != (want != passkey.Site{}) {
			t.Errorf("%s: got %+v, %v", address, got, err)
		}
	}
}
