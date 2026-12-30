package main

// The parts that are the same wherever the server runs: settings and routes.

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"path"
	"strings"
	"time"

	platform "github.com/simonschneider/apps/internal/platform/config"
	"github.com/simonschneider/apps/internal/platform/outbound"
	"github.com/simonschneider/apps/internal/platform/passkey"
)

type config struct {
	baseURL                        string
	issuer, clientID, clientSecret string        // of the OpenID Connect provider, if any
	passkeys                       *passkey.Site // nil when they are off
	inviteOnly                     bool
}

type app struct {
	db         *sql.DB
	instance   string // identifies this database, see openDB
	baseURL    string
	oidc       *oidc // nil without a provider
	passkeys   *passkey.Site
	inviteOnly bool // new accounts take an invitation
	now        func() time.Time
}

// env is where the settings are.
var env = platform.Env{App: "workout", Example: "https://workout.example.com"}

// loadConfig reads the settings from the environment. Next to those that all
// apps have, it's who can sign up.
func loadConfig() (config, platform.Config, error) {
	shared, err := env.Load()
	if err != nil {
		return config{}, shared, err
	}
	cfg := config{
		baseURL:      strings.TrimRight(shared.Auth.PublicURL.String(), "/"),
		issuer:       shared.Auth.Issuer,
		clientID:     shared.Auth.ClientID,
		clientSecret: shared.Auth.ClientSecret,
		passkeys:     shared.Auth.Passkeys,
	}
	switch v := env.Get("SIGNUP", "open"); v {
	case "open":
	case "invite":
		cfg.inviteOnly = true
	default:
		return cfg, shared, fmt.Errorf("WORKOUT_SIGNUP must be open or invite, not %q", v)
	}
	return cfg, shared, nil
}

// openApp is the server as the settings say, with its database.
func openApp(path string) (*app, platform.Config, error) {
	cfg, shared, err := loadConfig()
	if err != nil {
		return nil, shared, err
	}
	db, instance, err := openDB(path)
	if err != nil {
		return nil, shared, err
	}
	return newApp(cfg, db, instance), shared, nil
}

func newApp(cfg config, db *sql.DB, instance string) *app {
	a := &app{
		db:         db,
		instance:   instance,
		baseURL:    strings.TrimRight(cfg.baseURL, "/"),
		passkeys:   cfg.passkeys,
		inviteOnly: cfg.inviteOnly,
		now:        time.Now,
	}
	if cfg.issuer != "" {
		a.oidc = &oidc{
			issuer:       strings.TrimRight(cfg.issuer, "/"),
			clientID:     cfg.clientID,
			clientSecret: cfg.clientSecret,
			redirectURL:  a.baseURL + "/auth/callback",
			http:         &http.Client{Timeout: 10 * time.Second, Transport: outbound.Default()},
		}
	}
	return a
}

func (a *app) handler(web fs.FS) http.Handler {
	mux := http.NewServeMux()
	if a.oidc != nil {
		mux.HandleFunc("GET /auth/provider", a.login)
		mux.HandleFunc("GET /auth/callback", a.callback)
	}
	if a.passkeys != nil {
		mux.HandleFunc("GET /auth/login", authPage)
		a.passkeyRoutes(mux)
	} else {
		mux.HandleFunc("GET /auth/login", a.login)
	}
	mux.HandleFunc("GET /auth/account", authPage)
	mux.HandleFunc("GET /auth/auth.js", authScript)
	mux.HandleFunc("GET /auth/account.json", answer(a.account))
	mux.HandleFunc("POST /auth/logout", a.logout)
	mux.HandleFunc("POST /api/sync", a.sync)
	a.backupRoutes(mux)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := a.db.PingContext(r.Context()); err != nil {
			http.Error(w, "the database doesn't answer", http.StatusInternalServerError)
			return
		}
		io.WriteString(w, "ok\n")
	})
	mux.Handle("GET /", static(web))
	// Refuses state-changing requests that come from other sites.
	return http.NewCrossOriginProtection().Handler(mux)
}

// static serves the embedded web app. Every answer carries an ETag, so the
// service worker's background refresh costs a 304 when nothing has changed.
func static(web fs.FS) http.Handler {
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
	type file struct {
		body []byte
		etag string
	}
	files := map[string]file{}
	err := fs.WalkDir(web, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		body, err := fs.ReadFile(web, name)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(body)
		files[name] = file{body, `"` + hex.EncodeToString(sum[:8]) + `"`}
		return nil
	})
	if err != nil {
		log.Fatalf("read web files: %v", err)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		f, ok := files[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("ETag", f.etag)
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(f.body))
	})
}
