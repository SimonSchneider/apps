package platformtest

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/oidctest"
	"github.com/simonschneider/apps/internal/platform/passkey"
	"github.com/simonschneider/apps/internal/platform/passkeytest"
	"github.com/simonschneider/apps/internal/platform/store"
)

// SetupCode creates the first account in servers with passkeys.
const SetupCode = "correct horse battery"

// Env is a running server with a login provider next to it.
type Env struct {
	*testing.T
	URL      string
	Provider *oidctest.Provider
	// Site is where passkeys belong, if there are any.
	Site passkey.Site
	// Stop ends the server's live updates, as when it shuts down.
	Stop func()
}

// Option changes how people can sign in.
type Option func(*Env, *auth.Config)

// WithPasskeys lets people sign in with passkeys, next to the provider or
// instead of it.
func WithPasskeys(provider bool) Option {
	return func(e *Env, c *auth.Config) {
		e.Site = passkey.Site{ID: "127.0.0.1", Origin: c.PublicURL.String()}
		c.Passkeys, c.SetupCode = &e.Site, SetupCode
		if !provider {
			c.Issuer = ""
		}
	}
}

// Start starts the server that newApp returns, with a web app of three files.
func Start(t *testing.T, newApp func(done context.Context, cfg auth.Config, webApp fs.FS) (http.Handler, error), options ...Option) *Env {
	// Each needs the other's address, so start both with stand-in handlers.
	var provider, app http.Handler
	idp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { provider.ServeHTTP(w, r) }))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { app.ServeHTTP(w, r) }))
	p := oidctest.New(idp.URL, "test", "s3cret")
	provider = p
	public, _ := url.Parse(srv.URL)
	ctx, stop := context.WithCancel(t.Context())
	t.Cleanup(func() { stop(); srv.Close(); idp.Close() })
	e := &Env{T: t, URL: srv.URL, Provider: p, Stop: stop}
	cfg := auth.Config{PublicURL: public, Issuer: idp.URL, ClientID: "test", ClientSecret: "s3cret", SessionTTL: time.Hour}
	for _, change := range options {
		change(e, &cfg)
	}
	var err error
	app, err = newApp(ctx, cfg, fstest.MapFS{
		"index.html":           {Data: []byte("<title>app</title>")},
		"assets/app-1.js":      {Data: []byte("js")},
		"manifest.webmanifest": {Data: []byte("{}")},
	})
	if err != nil {
		t.Fatal(err)
	}
	return e
}

// Client is a browser, with cookies of its own.
type Client struct {
	Env *Env
	http.Client
	User store.User
}

// Body is for requests.
type Body = map[string]string

// Challenged is what the server asks of a passkey.
type Challenged struct {
	Challenge string
	User      store.User
	Known     []string
}

// Created is a new passkey, as the web app sends it.
type Created struct {
	passkey.Created
	Name string `json:"name"`
}

// Anonymous returns a browser that isn't signed in.
func (e *Env) Anonymous() *Client {
	jar, _ := cookiejar.New(nil)
	return &Client{Env: e, Client: http.Client{Jar: jar}}
}

// Login goes through the whole OIDC flow, as a browser would.
func (e *Env) Login(name string) *Client {
	e.Helper()
	c := e.Anonymous()
	c.CheckRedirect = func(r *http.Request, _ []*http.Request) error {
		if strings.HasSuffix(r.URL.Path, "/authorize") {
			r.URL.RawQuery += "&user=" + url.QueryEscape(name)
		}
		return nil
	}
	res, err := c.Get(e.URL + "/auth/login?return=/welcome")
	if err != nil {
		e.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.Request.URL.Path != "/welcome" {
		body, _ := io.ReadAll(res.Body)
		e.Fatalf("login ended at %s: %s %s", res.Request.URL, res.Status, body)
	}
	c.Call("GET", "/api/me", nil, 200, &c.User)
	return c
}

// Call makes a request, checks the status, and reads the answer into out unless
// that is nil.
func (c *Client) Call(method, path string, body any, wantStatus int, out any) {
	c.Env.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			c.Env.Fatal(err)
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.Env.URL+path, r)
	if err != nil {
		c.Env.Fatal(err)
	}
	res, err := c.Do(req)
	if err != nil {
		c.Env.Fatal(err)
	}
	defer res.Body.Close()
	got, _ := io.ReadAll(res.Body)
	if res.StatusCode != wantStatus {
		c.Env.Fatalf("%s %s: got %d %s, want %d", method, path, res.StatusCode, got, wantStatus)
	}
	if out != nil {
		if err := json.Unmarshal(got, out); err != nil {
			c.Env.Fatalf("%s %s: %v in %s", method, path, err, got)
		}
	}
}

// Sync sends edits as the user, see Write.
func (c *Client) Sync(ops ...map[string]any) store.SyncResponse {
	c.Env.Helper()
	var res store.SyncResponse
	c.Call("POST", "/api/sync", map[string]any{"user": c.User.ID, "device": c.User.Name, "ops": ops}, 200, &res)
	return res
}

// Write makes an edit of an entity's name.
func Write(typ, scope, id, name string) map[string]any {
	return map[string]any{"type": typ, "scope": scope, "id": id, "create": scope == id, "fields": map[string]string{"name": name},
		"stamp": fmt.Sprintf("%012x0000-testtest", time.Now().UnixMilli())}
}

// Listen returns the live updates that come in.
func (c *Client) Listen(device string) <-chan string {
	c.Env.Helper()
	res, err := c.Get(c.Env.URL + "/api/events?device=" + device)
	if err != nil {
		c.Env.Fatal(err)
	}
	c.Env.Cleanup(func() { res.Body.Close() })
	lines := make(chan string, 10)
	r := bufio.NewReader(res.Body)
	if first, err := r.ReadString('\n'); err != nil || !strings.HasPrefix(first, ":") {
		c.Env.Fatalf("got %q, %v", first, err)
	}
	go func() {
		defer close(lines)
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			if line == "data: sync\n" {
				lines <- line
			}
		}
	}()
	return lines
}

// WantEvent waits for a live update.
func WantEvent(t *testing.T, ch <-chan string, what string) {
	t.Helper()
	select {
	case _, ok := <-ch:
		if !ok {
			t.Fatal("stream ended while waiting for", what)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no event for", what)
	}
}

// WantQuiet checks that there's no live update.
func WantQuiet(t *testing.T, ch <-chan string, what string) {
	t.Helper()
	select {
	case <-ch:
		t.Fatal("unexpected event for", what)
	case <-time.After(50 * time.Millisecond):
	}
}

// Create makes a passkey, with an entitlement as the web app sends it.
func (c *Client) Create(d *passkeytest.Device, by Body) (joined struct{ Scope, Type string }) {
	c.Env.Helper()
	var ch Challenged
	c.Call("POST", "/auth/passkeys/challenge", by, 200, &ch)
	d.User = ch.User.ID
	c.Call("POST", "/auth/passkeys", Created{d.Create(ch.Challenge), "Phone"}, 200, &joined)
	c.Call("GET", "/api/me", nil, 200, &c.User)
	return joined
}

// SignIn uses a passkey.
func (c *Client) SignIn(d *passkeytest.Device, want int) {
	c.Env.Helper()
	var ch Challenged
	c.Call("POST", "/auth/passkeys/signin/challenge", nil, 200, &ch)
	c.Call("POST", "/auth/passkeys/signin", d.Use(ch.Challenge), want, nil)
}

// Invite makes an invitation to a scope, and returns its token.
func (c *Client) Invite(scope string) string {
	c.Env.Helper()
	var out struct{ Token string }
	c.Call("POST", "/api/scopes/"+scope+"/invites", Body{"role": "editor"}, 201, &out)
	return out.Token
}

// Backup makes a request as a program would, without cookies.
func (e *Env) Backup(path, authorization string, out any) (int, []byte) {
	e.Helper()
	req, _ := http.NewRequest("GET", e.URL+path, nil)
	if authorization != "" {
		req.Header.Set("Authorization", authorization)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		e.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if out != nil {
		if err := json.Unmarshal(body, out); err != nil {
			e.Fatalf("%v: %s", err, body)
		}
	}
	return res.StatusCode, body
}

// BackupToken makes a token, for the header of requests.
func (c *Client) BackupToken() string {
	c.Env.Helper()
	var made struct{ Token string }
	c.Call("POST", "/api/backup/tokens", nil, 201, &made)
	return "Bearer " + made.Token
}
