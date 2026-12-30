package server

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/simonschneider/apps/apps/workout/internal/auth"
	"github.com/simonschneider/apps/apps/workout/internal/store"
	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/passkey"
	"github.com/simonschneider/apps/internal/platform/passkeytest"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func newEnv(t *testing.T, options ...platformtest.Option) *platformtest.Env {
	return newEnvOn(t, filepath.Join(t.TempDir(), "test.db"), options...)
}

func newEnvOn(t *testing.T, path string, options ...platformtest.Option) *platformtest.Env {
	st, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return platformtest.Start(t, func(done context.Context, cfg signin.Config, webApp fs.FS) (http.Handler, error) {
		return New(done, st, auth.New(cfg, st), cfg, webApp)
	}, options...)
}

func TestAccountsAreByInvitation(t *testing.T) {
	e := newEnv(t, platformtest.WithPasskeys(false))
	site := e.Site
	sam := e.Anonymous()
	sam.Call("POST", "/auth/passkeys/challenge", map[string]any{"signUp": true, "name": "Sam"}, 401, nil)
	sam.Create(passkeytest.New(site), platformtest.Body{"setup": platformtest.SetupCode, "name": "Sam"})
	e.Anonymous().Call("POST", "/auth/passkeys/challenge", platformtest.Body{"setup": platformtest.SetupCode, "name": "Mallory"}, 404, nil)
	e.Anonymous().Call("POST", "/api/invites", nil, 401, nil)

	var invite struct{ Token string }
	sam.Call("POST", "/api/invites", nil, 201, &invite)
	var preview struct{ InvitedBy, Scope string }
	kim := e.Anonymous()
	kim.Call("GET", "/auth/invites/"+invite.Token, nil, 200, &preview)
	if preview.InvitedBy != "Sam" || preview.Scope != "" {
		t.Errorf("got %+v", preview)
	}
	// Someone who has an account doesn't use it up.
	sam.Call("POST", "/api/invites/"+invite.Token+"/accept", nil, 200, nil)
	kim.Create(passkeytest.New(site), platformtest.Body{"invite": invite.Token, "name": "Kim"})
	if kim.User.Name != "Kim" || kim.User.ID == sam.User.ID {
		t.Errorf("got %+v", kim.User)
	}
	e.Anonymous().Call("GET", "/auth/invites/"+invite.Token, nil, 404, nil)

	// Others can invite too, and nobody sees anyone else's log.
	kim.Call("POST", "/api/invites", nil, 201, nil)
	res := sam.Sync(map[string]any{"type": "log", "id": store.LogID(sam.User.ID), "scope": store.LogID(sam.User.ID), "create": true, "fields": map[string]any{"createdAt": 1}, "stamp": "0197a0b1c2d30000-testtest"})
	if res.Results[0] != platform.Accepted || len(res.Scopes) != 1 {
		t.Errorf("got %+v", res)
	}
	if res := kim.Sync(); len(res.Scopes) != 0 {
		t.Errorf("got %+v", res)
	}
}

func TestSignsInWithAPasskeyFromBefore(t *testing.T) {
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

	e := newEnvOn(t, path, platformtest.WithPasskeys(false))
	phone.Site = e.Site
	id := sha256.Sum256([]byte("passkey\nO0gR-i4UBdQI-Jkrrr9VWg"))
	phone.User = base64.RawURLEncoding.EncodeToString(id[:16]) // which the phone keeps with the passkey
	sam := e.Anonymous()
	var ch platformtest.Challenged
	sam.Call("POST", "/auth/passkeys/signin/challenge", nil, 200, &ch)
	sam.Call("POST", "/auth/passkeys/signin", phone.Use(ch.Challenge), 200, &sam.User)
	if sam.User.Name != "Sam" || len(sam.Sync().Changes) != 7 {
		t.Errorf("got %+v", sam.User)
	}
}

func TestBackupIsAFileThatCanBeImported(t *testing.T) {
	e := newEnv(t)
	sam := e.Login("Sam")
	var made struct{ Token string }
	sam.Call("POST", "/api/backup/tokens", nil, 201, &made)
	get := func(token string, want int) string {
		req, _ := http.NewRequest("GET", e.URL+"/api/backup", nil)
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
	log := store.LogID(sam.User.ID)
	sam.Sync(
		map[string]any{"type": "log", "id": log, "scope": log, "create": true, "fields": map[string]any{"createdAt": 1}, "stamp": "0197a0b1c2d30000-testtest"},
		map[string]any{"type": "exercise", "id": log + "_xfc609f35254d14cb", "scope": log, "fields": map[string]any{"key": "ex-squat", "name": "Squat", "deleted": true}, "stamp": "0197a0b1c2d30001-testtest"},
	)
	if got := get(made.Token, 200); got != `{"app":"workout","version":1,"records":[{"deleted":true,"id":"ex-squat","name":"Squat","type":"exercise","updatedAt":1750747693779}]}` {
		t.Errorf("got %s", got)
	}
}

// Phones may still run the app from before. An answer with records, or 404 or
// 405, would have it take its changes for sent, or give up on sending them.
func TestThePreviousAppKeepsItsChanges(t *testing.T) {
	e := newEnv(t)
	old := map[string]any{"scope": "abc.1", "cursor": 5, "records": []map[string]any{{"id": "ex-squat", "type": "exercise", "updatedAt": 1}}}
	var answer map[string]any
	e.Login("Sam").Call("POST", "/api/sync", old, 409, &answer)
	if answer["records"] != nil || answer["scope"] != nil || answer["account"] != nil {
		t.Errorf("got %v", answer)
	}
	e.Anonymous().Call("POST", "/api/sync", old, 401, nil)
	for from, to := range map[string]string{"/auth/account": "/account"} {
		c := e.Anonymous()
		res, err := c.Get(e.URL + from)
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
		e.Anonymous().Call("GET", path, nil, 404, nil)
	}
}
