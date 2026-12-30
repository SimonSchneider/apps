package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/simonschneider/apps/apps/workout/internal/auth"
	"github.com/simonschneider/apps/apps/workout/internal/store"
	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/oidctest"
	"github.com/simonschneider/apps/internal/platform/passkey"
	"github.com/simonschneider/apps/internal/platform/passkeytest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

type env struct {
	*testing.T
	url      string
	store    *store.Store
	provider *oidctest.Provider
	stop     func()
}

func newEnv(t *testing.T) *env { return newEnvWith(t, func(*signin.Config) {}) }

func newEnvWith(t *testing.T, change func(*signin.Config)) *env {
	return newEnvOn(t, filepath.Join(t.TempDir(), "test.db"), change)
}

func newEnvOn(t *testing.T, path string, change func(*signin.Config)) *env {
	st, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	// Each needs the other's address, so start both with stand-in handlers.
	var provider, app http.Handler
	idp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { provider.ServeHTTP(w, r) }))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { app.ServeHTTP(w, r) }))
	p := oidctest.New(idp.URL, "workout", "s3cret")
	provider = p
	public, _ := url.Parse(srv.URL)
	ctx, stop := context.WithCancel(t.Context())
	cfg := signin.Config{PublicURL: public, Issuer: idp.URL, ClientID: "workout", ClientSecret: "s3cret", SessionTTL: time.Hour}
	change(&cfg)
	a := auth.New(cfg, st)
	app, err = New(ctx, st, a, cfg, fstest.MapFS{
		"index.html":           {Data: []byte("<title>app</title>")},
		"assets/app-1.js":      {Data: []byte("js")},
		"manifest.webmanifest": {Data: []byte("{}")},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { stop(); srv.Close(); idp.Close(); st.Close() })
	return &env{T: t, url: srv.URL, store: st, provider: p, stop: stop}
}

type client struct {
	env *env
	http.Client
	user platform.User
}

func (e *env) anonymous() *client {
	jar, _ := cookiejar.New(nil)
	return &client{env: e, Client: http.Client{Jar: jar}}
}

// login goes through the whole OIDC flow, as a browser would.
func (e *env) login(name string) *client {
	e.Helper()
	c := e.anonymous()
	c.CheckRedirect = func(r *http.Request, _ []*http.Request) error {
		if strings.HasSuffix(r.URL.Path, "/authorize") {
			r.URL.RawQuery += "&user=" + url.QueryEscape(name)
		}
		return nil
	}
	res, err := c.Get(e.url + "/auth/login?return=/welcome")
	if err != nil {
		e.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.Request.URL.Path != "/welcome" {
		body, _ := io.ReadAll(res.Body)
		e.Fatalf("login ended at %s: %s %s", res.Request.URL, res.Status, body)
	}
	c.call("GET", "/api/me", nil, 200, &c.user)
	return c
}

func (c *client) call(method, path string, body any, wantStatus int, out any) {
	c.env.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			c.env.Fatal(err)
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.env.url+path, r)
	if err != nil {
		c.env.Fatal(err)
	}
	res, err := c.Do(req)
	if err != nil {
		c.env.Fatal(err)
	}
	defer res.Body.Close()
	got, _ := io.ReadAll(res.Body)
	if res.StatusCode != wantStatus {
		c.env.Fatalf("%s %s: got %d %s, want %d", method, path, res.StatusCode, got, wantStatus)
	}
	if out != nil {
		if err := json.Unmarshal(got, out); err != nil {
			c.env.Fatalf("%s %s: %v in %s", method, path, err, got)
		}
	}
}

func (c *client) sync(ops ...map[string]any) platform.SyncResponse {
	c.env.Helper()
	var res platform.SyncResponse
	c.call("POST", "/api/sync", map[string]any{"user": c.user.ID, "device": c.user.Name, "ops": ops}, 200, &res)
	return res
}

const setupCode = "correct horse battery"

func withPasskeys(site *passkey.Site) func(*signin.Config) {
	return func(c *signin.Config) {
		*site = passkey.Site{ID: "127.0.0.1", Origin: c.PublicURL.String()}
		c.Passkeys, c.SetupCode, c.Issuer = site, setupCode, ""
	}
}

type body = map[string]any

type challenged struct {
	Challenge string
	User      platform.User
}

// create makes a passkey, with an entitlement as the web app sends it.
func (c *client) create(d *passkeytest.Device, by body) {
	c.env.Helper()
	var ch challenged
	c.call("POST", "/auth/passkeys/challenge", by, 200, &ch)
	d.User = ch.User.ID
	c.call("POST", "/auth/passkeys", d.Create(ch.Challenge), 200, nil)
	c.call("GET", "/api/me", nil, 200, &c.user)
}

func TestAccountsAreByInvitation(t *testing.T) {
	var site passkey.Site
	e := newEnvWith(t, withPasskeys(&site))
	sam := e.anonymous()
	sam.call("POST", "/auth/passkeys/challenge", body{"signUp": true, "name": "Sam"}, 401, nil)
	sam.create(passkeytest.New(site), body{"setup": setupCode, "name": "Sam"})
	e.anonymous().call("POST", "/auth/passkeys/challenge", body{"setup": setupCode, "name": "Mallory"}, 404, nil)
	e.anonymous().call("POST", "/api/invites", nil, 401, nil)

	var invite struct{ Token string }
	sam.call("POST", "/api/invites", nil, 201, &invite)
	var preview struct{ InvitedBy, Scope string }
	kim := e.anonymous()
	kim.call("GET", "/auth/invites/"+invite.Token, nil, 200, &preview)
	if preview.InvitedBy != "Sam" || preview.Scope != "" {
		t.Errorf("got %+v", preview)
	}
	// Someone who has an account doesn't use it up.
	sam.call("POST", "/api/invites/"+invite.Token+"/accept", nil, 200, nil)
	kim.create(passkeytest.New(site), body{"invite": invite.Token, "name": "Kim"})
	if kim.user.Name != "Kim" || kim.user.ID == sam.user.ID {
		t.Errorf("got %+v", kim.user)
	}
	e.anonymous().call("GET", "/auth/invites/"+invite.Token, nil, 404, nil)

	// Others can invite too, and nobody sees anyone else's log.
	kim.call("POST", "/api/invites", nil, 201, nil)
	res := sam.sync(body{"type": "log", "id": store.LogID(sam.user.ID), "scope": store.LogID(sam.user.ID), "create": true, "fields": body{"createdAt": 1}, "stamp": "0197a0b1c2d30000-testtest"})
	if res.Results[0] != platform.Accepted || len(res.Scopes) != 1 {
		t.Errorf("got %+v", res)
	}
	if res := kim.sync(); len(res.Scopes) != 0 {
		t.Errorf("got %+v", res)
	}
}

func TestSignsInWithAPasskeyFromBefore(t *testing.T) {
	var site passkey.Site
	path := filepath.Join(t.TempDir(), "before.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	script, err := os.ReadFile("../../testdata/before.sql")
	if err != nil {
		t.Fatal(err)
	}
	phone := passkeytest.New(passkey.Site{})
	key, _ := x509.MarshalPKIXPublicKey(phone.Key.Public())
	if _, err := db.Exec(string(script)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE passkeys SET id = ?, public_key = ?; UPDATE sessions SET passkey_id = NULL`, phone.ID.String(), key); err != nil {
		t.Fatal(err)
	}
	db.Close()

	e := newEnvOn(t, path, withPasskeys(&site))
	phone.Site = site
	id := sha256.Sum256([]byte("passkey\nO0gR-i4UBdQI-Jkrrr9VWg"))
	phone.User = base64.RawURLEncoding.EncodeToString(id[:16]) // which the phone keeps with the passkey
	sam := e.anonymous()
	var ch challenged
	sam.call("POST", "/auth/passkeys/signin/challenge", nil, 200, &ch)
	sam.call("POST", "/auth/passkeys/signin", phone.Use(ch.Challenge), 200, &sam.user)
	if sam.user.Name != "Sam" || len(sam.sync().Changes) != 7 {
		t.Errorf("got %+v", sam.user)
	}
}

func TestBackupIsAFileThatCanBeImported(t *testing.T) {
	e := newEnv(t)
	sam := e.login("Sam")
	var made struct{ Token string }
	sam.call("POST", "/api/backup/tokens", nil, 201, &made)
	get := func(token string, want int) string {
		req, _ := http.NewRequest("GET", e.url+"/api/backup", nil)
		req.Header.Set("Authorization", "bearer "+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Errorf("got %s %s", res.Status, b)
		}
		return strings.TrimSpace(string(b))
	}
	get("nope", 401)
	if got := get(made.Token, 200); got != `{"app":"workout","version":1,"records":[]}` {
		t.Errorf("got %s", got)
	}
	log := store.LogID(sam.user.ID)
	sam.sync(
		body{"type": "log", "id": log, "scope": log, "create": true, "fields": body{"createdAt": 1}, "stamp": "0197a0b1c2d30000-testtest"},
		body{"type": "exercise", "id": log + "_xfc609f35254d14cb", "scope": log, "fields": body{"key": "ex-squat", "name": "Squat", "deleted": true}, "stamp": "0197a0b1c2d30001-testtest"},
	)
	if got := get(made.Token, 200); got != `{"app":"workout","version":1,"records":[{"deleted":true,"id":"ex-squat","name":"Squat","type":"exercise","updatedAt":1750747693779}]}` {
		t.Errorf("got %s", got)
	}
}

// Phones may still run the app from before. An answer with records, or 404 or
// 405, would have it take its changes for sent, or give up on sending them.
func TestThePreviousAppKeepsItsChanges(t *testing.T) {
	e := newEnv(t)
	old := body{"scope": "abc.1", "cursor": 5, "records": []body{{"id": "ex-squat", "type": "exercise", "updatedAt": 1}}}
	var answer map[string]any
	e.login("Sam").call("POST", "/api/sync", old, 409, &answer)
	if answer["records"] != nil || answer["scope"] != nil || answer["account"] != nil {
		t.Errorf("got %v", answer)
	}
	e.anonymous().call("POST", "/api/sync", old, 401, nil)
	for from, to := range map[string]string{"/auth/account": "/account"} {
		c := e.anonymous()
		res, err := c.Get(e.url + from)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.Request.URL.Path != to {
			t.Errorf("%s leads to %s", from, res.Request.URL)
		}
	}
	// Its service worker would keep the wrong answer for these.
	for _, path := range []string{"/src/app.js", "/dashboard.css"} {
		e.anonymous().call("GET", path, nil, 404, nil)
	}
}
