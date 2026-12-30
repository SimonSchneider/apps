// Package auth signs people in through an OpenID Connect provider, with a
// passkey, or either, and keeps them signed in with the app's own session
// cookie.
//
// The provider is only needed at the moment of signing in. If it is down,
// existing sessions carry on.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"

	"github.com/simonschneider/apps/internal/platform/outbound"
	"github.com/simonschneider/apps/internal/platform/passkey"
	"github.com/simonschneider/apps/internal/platform/store"
)

const (
	loginTTL     = 10 * time.Minute
	callbackPath = "/auth/callback"
)

// App is what differs between the apps.
type App struct {
	ID    string // starts the names of its cookies, so changing it signs everyone out
	Name  string
	Texts Texts
}

// Texts are for people who sign in, in the app's language. All are needed.
type Texts struct {
	Failed         string // the title of a page with one of the reasons below
	Back           string // the link from there to the app
	Unreachable    string // the login provider
	Wrong          string // anything else that failed
	Expired        string
	Refused        string // by the login provider
	Incomplete     string
	Unnamed        string // for users whose provider has no name for them
	UnknownPasskey string
	SetupCode      string // when it's the wrong one
	Late           string // or the link was used
	LastPasskey    string // which can't be removed
	BadPasskey     string
}

// Config says how people can sign in.
type Config struct {
	PublicURL    *url.URL
	Issuer       string // of the OIDC provider, empty to do without
	ClientID     string
	ClientSecret string // empty for a public client; PKCE is always used
	SessionTTL   time.Duration

	Passkeys *passkey.Site // nil to do without
	// SetupCode is a secret that lets someone create the first account with a
	// passkey. Everyone else is invited.
	SetupCode string
}

// Auth serves the /auth/ routes and authenticates requests.
type Auth struct {
	app   App
	cfg   Config
	store *store.Store
	// Notify wakes the devices of users who have something new to fetch.
	Notify func(userIDs []string)

	mu       sync.Mutex
	provider *oidc.Provider // nil until first needed
}

// New does not contact the provider, so the app can start before it does.
func New(app App, cfg Config, st *store.Store) *Auth {
	return &Auth{app: app, cfg: cfg, store: st, Notify: func([]string) {}}
}

// Session is an authenticated request's identity.
type Session struct {
	User    store.User
	Expires time.Time
}

// Session returns store.ErrNotFound if the request isn't signed in.
func (a *Auth) Session(r *http.Request) (Session, error) {
	c, err := r.Cookie(a.app.ID + "_session")
	if err != nil {
		return Session{}, store.ErrNotFound
	}
	user, expires, err := a.store.Session(r.Context(), c.Value)
	return Session{User: user, Expires: expires}, err
}

// Register adds the /auth/ routes.
func (a *Auth) Register(mux *http.ServeMux) {
	if a.cfg.Issuer != "" {
		mux.HandleFunc("GET /auth/login", a.login)
		mux.HandleFunc("GET "+callbackPath, a.callback)
	}
	if a.cfg.Passkeys != nil {
		a.registerPasskeys(mux)
	}
	mux.HandleFunc("GET /auth/options", a.options)
	mux.HandleFunc("POST /auth/logout", a.logout)
}

// pendingLogin ties the provider's answer to the browser that asked.
type pendingLogin struct {
	State    string `json:"state"`
	Nonce    string `json:"nonce"`
	Verifier string `json:"verifier"`
	Return   string `json:"return"`
}

func (a *Auth) login(w http.ResponseWriter, r *http.Request) {
	_, conf, err := a.client(r.Context())
	if err != nil {
		a.fail(w, http.StatusBadGateway, a.app.Texts.Unreachable, err)
		return
	}
	p := pendingLogin{State: rand.Text(), Nonce: rand.Text(), Verifier: oauth2.GenerateVerifier(), Return: safeReturn(r.URL.Query().Get("return"))}
	value, err := json.Marshal(p)
	if err != nil {
		a.fail(w, http.StatusInternalServerError, a.app.Texts.Wrong, err)
		return
	}
	a.setCookie(w, a.app.ID+"_login", "/auth/", base64.RawURLEncoding.EncodeToString(value), loginTTL)
	http.Redirect(w, r, conf.AuthCodeURL(p.State, oidc.Nonce(p.Nonce), oauth2.S256ChallengeOption(p.Verifier)), http.StatusFound)
}

func (a *Auth) callback(w http.ResponseWriter, r *http.Request) {
	p, err := a.readPendingLogin(r)
	q := r.URL.Query()
	if err != nil || subtle.ConstantTimeCompare([]byte(q.Get("state")), []byte(p.State)) != 1 {
		a.fail(w, http.StatusBadRequest, a.app.Texts.Expired, err)
		return
	}
	a.setCookie(w, a.app.ID+"_login", "/auth/", "", -1)
	if e := q.Get("error"); e != "" {
		a.fail(w, http.StatusForbidden, a.app.Texts.Refused, fmt.Errorf("%s: %s", e, q.Get("error_description")))
		return
	}
	user, err := a.exchange(r.Context(), q.Get("code"), p)
	if err != nil {
		a.fail(w, http.StatusBadGateway, a.app.Texts.Incomplete, err)
		return
	}
	token, err := a.store.CreateSession(r.Context(), user.ID, a.cfg.SessionTTL)
	if err != nil {
		a.fail(w, http.StatusInternalServerError, a.app.Texts.Wrong, err)
		return
	}
	a.setSession(w, token)
	http.Redirect(w, r, p.Return, http.StatusFound)
}

// exchange trades the authorization code for a verified identity.
func (a *Auth) exchange(ctx context.Context, code string, p pendingLogin) (store.User, error) {
	provider, conf, err := a.client(ctx)
	if err != nil {
		return store.User{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	tokens, err := conf.Exchange(ctx, code, oauth2.VerifierOption(p.Verifier))
	if err != nil {
		return store.User{}, err
	}
	raw, ok := tokens.Extra("id_token").(string)
	if !ok {
		return store.User{}, errors.New("the provider sent no id_token")
	}
	idToken, err := provider.Verifier(&oidc.Config{ClientID: a.cfg.ClientID}).Verify(ctx, raw)
	if err != nil {
		return store.User{}, err
	}
	if subtle.ConstantTimeCompare([]byte(idToken.Nonce), []byte(p.Nonce)) != 1 {
		return store.User{}, errors.New("nonce mismatch")
	}
	var c profile
	if err := idToken.Claims(&c); err != nil {
		return store.User{}, err
	}
	if c.displayName() == "" {
		// Many providers only put profile claims in the userinfo response.
		info, err := provider.UserInfo(ctx, conf.TokenSource(ctx, tokens))
		if err != nil {
			return store.User{}, err
		}
		if info.Subject != idToken.Subject {
			return store.User{}, errors.New("userinfo is about someone else")
		}
		if err := info.Claims(&c); err != nil {
			return store.User{}, err
		}
	}
	name := c.displayName()
	if name == "" {
		name = a.app.Texts.Unnamed
	}
	return a.store.UpsertUser(ctx, idToken.Issuer, idToken.Subject, name, c.Email)
}

type profile struct {
	Name     string `json:"name"`
	Username string `json:"preferred_username"`
	Email    string `json:"email"`
}

func (p profile) displayName() string {
	for _, s := range []string{p.Name, p.Username, p.Email} {
		if s = strings.TrimSpace(s); s != "" {
			return s
		}
	}
	return ""
}

func (a *Auth) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(a.app.ID + "_session"); err == nil {
		if err := a.store.DeleteSession(r.Context(), c.Value); err != nil {
			a.fail(w, http.StatusInternalServerError, a.app.Texts.Wrong, err)
			return
		}
	}
	a.setCookie(w, a.app.ID+"_session", "/", "", -1)
	w.WriteHeader(http.StatusNoContent)
}

// client discovers the provider on first use, and again until that succeeds.
func (a *Auth) client(ctx context.Context) (*oidc.Provider, *oauth2.Config, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.provider == nil {
		// The provider keeps this context for fetching keys later, so it must
		// outlive the request. The client's timeout bounds each call instead.
		ctx = oidc.ClientContext(context.WithoutCancel(ctx), &http.Client{Timeout: 10 * time.Second, Transport: outbound.Default()})
		provider, err := oidc.NewProvider(ctx, a.cfg.Issuer)
		if err != nil {
			return nil, nil, err
		}
		a.provider = provider
	}
	return a.provider, &oauth2.Config{
		ClientID:     a.cfg.ClientID,
		ClientSecret: a.cfg.ClientSecret,
		Endpoint:     a.provider.Endpoint(),
		RedirectURL:  a.cfg.PublicURL.JoinPath(callbackPath).String(),
		Scopes:       []string{oidc.ScopeOpenID, "profile", "email"},
	}, nil
}

func (a *Auth) setSession(w http.ResponseWriter, token string) {
	a.setCookie(w, a.app.ID+"_session", "/", token, a.cfg.SessionTTL)
}

func (a *Auth) setCookie(w http.ResponseWriter, name, path, value string, ttl time.Duration) {
	c := &http.Cookie{
		Name: name, Value: value, Path: path,
		HttpOnly: true, Secure: a.cfg.PublicURL.Scheme == "https", SameSite: http.SameSiteLaxMode,
		MaxAge: int(ttl.Seconds()),
	}
	if ttl < 0 {
		c.MaxAge = -1
	}
	http.SetCookie(w, c)
}

func (a *Auth) readPendingLogin(r *http.Request) (p pendingLogin, err error) {
	c, err := r.Cookie(a.app.ID + "_login")
	if err != nil {
		return p, err
	}
	value, err := base64.RawURLEncoding.DecodeString(c.Value)
	if err != nil {
		return p, err
	}
	if err := json.Unmarshal(value, &p); err != nil {
		return p, err
	}
	if p.State == "" {
		return p, errors.New("no state")
	}
	p.Return = safeReturn(p.Return)
	return p, nil
}

// safeReturn only lets a login end on a path of this site.
func safeReturn(path string) string {
	u, err := url.Parse(path)
	if err != nil || u.IsAbs() || u.Host != "" || !strings.HasPrefix(path, "/") ||
		strings.HasPrefix(path, "//") || strings.ContainsAny(path, "\\\r\n\t") {
		return "/"
	}
	return path
}

func (a *Auth) fail(w http.ResponseWriter, status int, message string, err error) {
	slog.Warn("login failed", "reason", message, "err", err)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(status)
	io.WriteString(w, `<!doctype html><meta name="viewport" content="width=device-width"><title>`+html.EscapeString(a.app.Name)+`</title>`+
		`<h1>`+html.EscapeString(a.app.Texts.Failed)+`</h1><p>`+html.EscapeString(message)+`</p><p><a href="/">`+html.EscapeString(a.app.Texts.Back)+`</a></p>`)
}
