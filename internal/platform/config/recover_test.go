package config_test

import (
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/passkey"
	"github.com/simonschneider/apps/internal/platform/platformtest"
)

func TestRecover(t *testing.T) {
	env := config.Env{App: "test"}
	st, err := platformtest.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	for subject, name := range map[string]string{"1": "Anna", "2": "Anna", "3": "Bert"} {
		if _, err := st.UpsertUser(t.Context(), "https://id.example.com", subject, name, ""); err != nil {
			t.Fatal(err)
		}
	}
	cfg := config.Config{Auth: signin.Config{PublicURL: &url.URL{Scheme: "https", Host: "test.example.com"}}}
	if _, err := env.Recover(t.Context(), cfg, st, "Bert"); err == nil {
		t.Error("made a link without passkeys")
	}
	cfg.Auth.Passkeys = &passkey.Site{}
	if text, err := env.Recover(t.Context(), cfg, st, "bert"); err != nil || !strings.Contains(text, "https://test.example.com/passkey/") {
		t.Error(text, err)
	}
	for who, want := range map[string]string{"Anna": "several people", "Carl": "nobody"} {
		if _, err := env.Recover(t.Context(), cfg, st, who); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", who, err)
		}
	}
}
