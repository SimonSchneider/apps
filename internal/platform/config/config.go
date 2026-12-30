// Package config reads the settings that all apps have from the environment.
package config

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/passkey"
	"github.com/simonschneider/apps/internal/platform/store"
)

// Env is where an app's settings are.
type Env struct {
	App     string // the settings of "my-app" start with MY_APP_
	Example string // of an address, for whoever got it wrong
}

// Config is what all apps have.
type Config struct {
	Addr string
	DB   string // file
	Auth auth.Config
}

// Name returns the whole name of a setting.
func (e Env) Name(setting string) string {
	return strings.ToUpper(strings.ReplaceAll(e.App, "-", "_")) + "_" + setting
}

// Get returns a setting, or what to use if it isn't set.
func (e Env) Get(setting, fallback string) string {
	if v := os.Getenv(e.Name(setting)); v != "" {
		return v
	}
	return fallback
}

// Secret returns a setting that may also be in a file, whose name is then in the
// setting with _FILE after it.
func (e Env) Secret(setting string) (string, error) {
	file := e.Get(setting+"_FILE", "")
	if file == "" {
		return e.Get(setting, ""), nil
	}
	b, err := os.ReadFile(file)
	return strings.TrimSpace(string(b)), err
}

// Switch returns whether a setting is on.
func (e Env) Switch(setting, fallback string) (bool, error) {
	switch v := e.Get(setting, fallback); v {
	case "on":
		return true, nil
	case "off":
		return false, nil
	default:
		return false, fmt.Errorf("%s must be on or off, got %q", e.Name(setting), v)
	}
}

// DatabasePath is where the database is.
func (e Env) DatabasePath() string { return e.Get("DB", e.App+".db") }

// Address is what to listen on.
func (e Env) Address() string { return e.Get("ADDR", ":8080") }

// Load reads the settings, and says everything that's wrong with them.
func (e Env) Load() (Config, error) {
	var errs []error
	check := func(err error) {
		if err != nil {
			errs = append(errs, err)
		}
	}
	required := func(setting string) string {
		v := e.Get(setting, "")
		if v == "" {
			check(fmt.Errorf("%s is not set", e.Name(setting)))
		}
		return v
	}
	c := Config{Addr: e.Address(), DB: e.DatabasePath(), Auth: auth.Config{Issuer: e.Get("OIDC_ISSUER", ""), ClientID: e.Get("OIDC_CLIENT_ID", "")}}
	var err error
	c.Auth.ClientSecret, err = e.Secret("OIDC_CLIENT_SECRET")
	check(err)
	c.Auth.SetupCode, err = e.Secret("SETUP_CODE")
	check(err)
	if raw := required("URL"); raw != "" {
		u, err := url.Parse(raw)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || strings.Trim(u.Path, "/") != "" {
			check(fmt.Errorf("%s must look like %s, got %q", e.Name("URL"), e.Example, raw))
		}
		c.Auth.PublicURL = u
	}
	passkeys, err := e.Switch("PASSKEYS", "off")
	check(err)
	if passkeys && c.Auth.PublicURL != nil && c.Auth.PublicURL.Host != "" {
		site, err := passkey.NewSite(c.Auth.PublicURL)
		if err != nil {
			check(fmt.Errorf("%s: %w", e.Name("URL"), err))
		}
		c.Auth.Passkeys = &site
	}
	if !passkeys || c.Auth.Issuer != "" || c.Auth.ClientID != "" {
		required("OIDC_ISSUER")
		required("OIDC_CLIENT_ID")
	}
	if n := len(c.Auth.SetupCode); n > 0 && n < auth.MinSetupCode {
		// Nothing else keeps strangers from trying codes.
		check(fmt.Errorf("%s must have at least %d characters", e.Name("SETUP_CODE"), auth.MinSetupCode))
	}
	ttl, err := time.ParseDuration(e.Get("SESSION_TTL", "2160h"))
	if err != nil || ttl <= 0 {
		check(fmt.Errorf("%s must be a duration such as 720h", e.Name("SESSION_TTL")))
	}
	c.Auth.SessionTTL = ttl
	return c, errors.Join(errs...)
}

// Recover makes a link that lets someone who lost their passkeys add a new one,
// given their name, email address or id. It returns what to tell whoever asked.
func (e Env) Recover(ctx context.Context, cfg Config, st *store.Store, who string) (string, error) {
	if cfg.Auth.Passkeys == nil {
		return "", fmt.Errorf("this only helps with passkeys, and %s isn't on", e.Name("PASSKEYS"))
	}
	users, err := st.FindUsers(ctx, who)
	if err != nil {
		return "", err
	}
	switch len(users) {
	case 0:
		return "", fmt.Errorf("there's nobody called %q", who)
	case 1:
	default:
		var ids strings.Builder
		for _, u := range users {
			fmt.Fprintf(&ids, "\n  %s  %s %s", u.ID, u.Name, u.Email)
		}
		return "", fmt.Errorf("several people are called %q. Use one of these ids instead:%s", who, ids.String())
	}
	token, err := st.CreatePasskeyLink(ctx, users[0].ID, store.RecoveryLinkTTL)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("Send this link to %s only. It lets whoever opens it into the account, once, for 24 hours:\n\n  %s", users[0].Name, cfg.Auth.PublicURL.JoinPath("passkey", token)), nil
}
