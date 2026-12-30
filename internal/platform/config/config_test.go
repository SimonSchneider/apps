package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoad(t *testing.T) {
	env := Env{App: "example", Example: "https://app.example.com"}
	if _, err := env.Load(); err == nil {
		t.Error("nothing is set, and that's fine")
	} else {
		for _, name := range []string{"EXAMPLE_URL", "EXAMPLE_OIDC_ISSUER", "EXAMPLE_OIDC_CLIENT_ID"} {
			if !strings.Contains(err.Error(), name) {
				t.Errorf("%s isn't mentioned: %v", name, err)
			}
		}
	}

	t.Setenv("EXAMPLE_URL", "https://app.example.com")
	t.Setenv("EXAMPLE_PASSKEYS", "on")
	file := filepath.Join(t.TempDir(), "code")
	if err := os.WriteFile(file, []byte("a code that is long enough\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("EXAMPLE_SETUP_CODE_FILE", file)
	c, err := env.Load()
	if err != nil {
		t.Fatal(err)
	}
	if c.Auth.Passkeys == nil || c.Auth.SetupCode != "a code that is long enough" || c.DB != "example.db" || c.Addr != ":8080" {
		t.Errorf("got %+v", c)
	}

	for name, wrong := range map[string]string{"URL": "app.example.com", "PASSKEYS": "yes", "SESSION_TTL": "a week", "SETUP_CODE_FILE": file + "x"} {
		t.Run(name, func(t *testing.T) {
			t.Setenv("EXAMPLE_"+name, wrong)
			if _, err := env.Load(); err == nil {
				t.Errorf("%q is accepted", wrong)
			}
		})
	}
	t.Setenv("EXAMPLE_SETUP_CODE_FILE", "")
	t.Setenv("EXAMPLE_SETUP_CODE", "short")
	if _, err := env.Load(); err == nil {
		t.Error("a short setup code is accepted")
	}
}
