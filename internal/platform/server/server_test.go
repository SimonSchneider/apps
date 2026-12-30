package server_test

import (
	"context"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	"github.com/simonschneider/apps/internal/platform/server"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func newEnv(t *testing.T, options ...platformtest.Option) *platformtest.Env {
	st, err := platformtest.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return platformtest.Start(t, func(done context.Context, cfg auth.Config, webApp fs.FS) (http.Handler, error) {
		s := server.New(done, st, auth.New(platformtest.App, cfg, st))
		s.AccountInvites()
		s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token, nil) })
		return s.Handler(cfg.PublicURL, webApp, "img-src 'self'")
	}, options...)
}

func TestLogin(t *testing.T) {
	for _, userInfo := range []bool{false, true} {
		t.Run(fmt.Sprintf("userinfo=%v", userInfo), func(t *testing.T) {
			e := newEnv(t)
			e.Provider.ProfileInUserInfo = userInfo
			c := e.Login("Anna")
			if c.User.Name != "Anna" || c.User.Email != "anna@example.com" {
				t.Fatalf("got %+v", c.User)
			}
			if again := e.Login("Anna"); again.User.ID != c.User.ID {
				t.Fatal("a second login made a second user")
			}
			c.Call("POST", "/auth/logout", nil, 204, nil)
			c.Call("GET", "/api/me", nil, 401, nil)
		})
	}
}

func TestLoginNeedsTheSameBrowser(t *testing.T) {
	e := newEnv(t)
	attacker, victim := e.Anonymous(), e.Anonymous()
	var callback string
	attacker.CheckRedirect = func(r *http.Request, _ []*http.Request) error {
		if strings.HasSuffix(r.URL.Path, "/authorize") {
			r.URL.RawQuery += "&user=mallory"
		}
		if r.URL.Path == "/auth/callback" {
			callback = r.URL.String()
			return http.ErrUseLastResponse
		}
		return nil
	}
	if _, err := attacker.Get(e.URL + "/auth/login"); err != nil {
		t.Fatal(err)
	}
	res, err := victim.Get(callback)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != 400 {
		t.Fatal("got", res.Status)
	}
	victim.Call("GET", "/api/me", nil, 401, nil)
}

func TestLoginOnlyReturnsToThisSite(t *testing.T) {
	e := newEnv(t)
	for _, bad := range []string{"https://evil.example", "//evil.example", `/\evil.example`, "/\t/evil.example", "javascript:alert(1)"} {
		c := e.Anonymous()
		var last string
		c.CheckRedirect = func(r *http.Request, _ []*http.Request) error {
			if strings.HasSuffix(r.URL.Path, "/authorize") {
				r.URL.RawQuery += "&user=anna"
			}
			last = r.URL.String()
			return nil
		}
		if _, err := c.Get(e.URL + "/auth/login?return=" + url.QueryEscape(bad)); err != nil {
			t.Fatal(err)
		}
		if last != e.URL+"/" {
			t.Errorf("return=%q ended at %s", bad, last)
		}
	}
}

func TestAPINeedsLogin(t *testing.T) {
	c := newEnv(t).Anonymous()
	c.Call("GET", "/api/me", nil, 401, nil)
	c.Call("GET", "/api/events", nil, 401, nil)
	c.Call("POST", "/api/sync", map[string]any{}, 401, nil)
	c.Call("GET", "/api/scopes/list-aaa/sharing", nil, 401, nil)
	c.Call("POST", "/api/invites/x/accept", nil, 401, nil)
}

func TestCrossSiteRequestsAreRefused(t *testing.T) {
	e := newEnv(t)
	c := e.Login("Anna")
	req, _ := http.NewRequest("POST", e.URL+"/auth/logout", nil)
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != 403 {
		t.Fatal("got", res.Status)
	}
	c.Call("GET", "/api/me", nil, 200, nil)
}

func TestSyncRefusesAnotherUsersEdits(t *testing.T) {
	e := newEnv(t)
	a, b := e.Login("Anna"), e.Login("Bert")
	b.Call("POST", "/api/sync", map[string]any{"user": a.User.ID, "ops": []any{platformtest.Write("list", "list-aaa", "list-aaa", "Food")}}, 409, nil)
	if res := b.Sync(); len(res.Scopes) != 0 {
		t.Fatalf("got %+v", res.Scopes)
	}
}

func TestSharingEndToEnd(t *testing.T) {
	e := newEnv(t)
	a, b := e.Login("Anna"), e.Login("Bert")
	annaSame, annaOther, bert := a.Listen("Anna"), a.Listen("tablet"), b.Listen("phone")

	a.Sync(platformtest.Write("list", "list-aaa", "list-aaa", "Food"))
	platformtest.WantEvent(t, annaOther, "the user's other device")
	platformtest.WantQuiet(t, annaSame, "the device that made the change")
	platformtest.WantQuiet(t, bert, "a list that isn't shared")
	b.Call("GET", "/api/scopes/list-aaa/sharing", nil, 404, nil)

	var invite struct{ Token string }
	a.Call("POST", "/api/scopes/list-aaa/invites", map[string]string{"role": "editor"}, 201, &invite)
	var preview platform.InvitePreview
	b.Call("GET", "/api/invites/"+invite.Token, nil, 200, &preview)
	if preview.Name != "Food" || preview.InvitedBy != "Anna" {
		t.Errorf("got %+v", preview)
	}
	b.Call("POST", "/api/invites/"+invite.Token+"/accept", nil, 200, nil)
	platformtest.WantEvent(t, bert, "getting access")
	if res := b.Sync(); len(res.Changes) != 1 || res.Scopes[0].Role != platform.Editor {
		t.Fatalf("got %+v", res)
	}
	a.Sync(platformtest.Write("listItem", "list-aaa", "item-milk", "Milk"))
	platformtest.WantEvent(t, bert, "a change to a shared list")

	member := "/api/scopes/list-aaa/members/" + b.User.ID
	b.Call("PUT", member, map[string]string{"role": "owner"}, 403, nil)
	a.Call("PUT", member, map[string]string{"role": "boss"}, 400, nil)
	a.Call("PUT", member, map[string]string{"role": "viewer"}, 204, nil)
	platformtest.WantEvent(t, bert, "a new role")
	a.Call("DELETE", member, nil, 204, nil)
	platformtest.WantEvent(t, bert, "losing access")
	if res := b.Sync(); len(res.Scopes) != 0 || len(res.Changes) != 0 {
		t.Fatalf("got %+v", res)
	}
	a.Call("DELETE", "/api/scopes/list-aaa/members/"+a.User.ID, nil, 409, nil)

	// Live connections end when the server shuts down.
	e.Stop()
	for range bert {
	}
}

func TestStaticFiles(t *testing.T) {
	e := newEnv(t)
	for path, want := range map[string]struct {
		status      int
		cache, body string
	}{
		"/":                  {200, "no-cache", "<title>app</title>"},
		"/index.html":        {200, "no-cache", "<title>app</title>"},
		"/lists/abc":         {200, "no-cache", "<title>app</title>"},
		"/assets/app-1.js":   {200, "public, max-age=31536000, immutable", "js"},
		"/assets/app-old.js": {404, "no-cache", "404 page not found\n"},
		"/api/nope":          {404, "", `{"error":"not found"}` + "\n"},
	} {
		res, err := http.Get(e.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		if res.StatusCode != want.status || res.Header.Get("Cache-Control") != want.cache || string(body) != want.body {
			t.Errorf("%s: got %d %q %q", path, res.StatusCode, res.Header.Get("Cache-Control"), body)
		}
		if policy := res.Header.Get("Content-Security-Policy"); !strings.Contains(policy, "default-src 'self'; img-src 'self'") {
			t.Errorf("%s: unexpected content security policy %q", path, policy)
		}
	}
}

func TestBackupTokensOnlyDownload(t *testing.T) {
	e := newEnv(t)
	token := e.Login("Anna").BackupToken()
	for _, path := range []string{"/api/me", "/api/backup/tokens"} {
		if status, _ := e.Backup(path, token, nil); status != 401 {
			t.Errorf("%s: got %d", path, status)
		}
	}
	for _, authorization := range []string{"", "Bearer", "Bearer ", "Bearer nope", "Basic nope"} {
		for _, path := range []string{"/api/backup"} {
			if status, _ := e.Backup(path, authorization, nil); status != 401 {
				t.Errorf("%q: got %d", authorization, status)
			}
		}
	}
	e.Anonymous().Call("POST", "/api/backup/tokens", nil, 401, nil)
}
