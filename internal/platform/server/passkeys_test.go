package server_test

import (
	"testing"

	"github.com/simonschneider/apps/internal/platform/passkeytest"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func TestPasskeyAccounts(t *testing.T) {
	e := newEnv(t, platformtest.WithPasskeys(false))
	site := e.Site
	phone := passkeytest.New(site)
	anna := e.Anonymous()
	var options struct{ Provider, Passkeys, Setup bool }
	anna.Call("GET", "/auth/options", nil, 200, &options)
	if options.Provider || !options.Passkeys || !options.Setup {
		t.Fatalf("got %+v", options)
	}

	// The first account takes the setup code, and works once.
	anna.Call("POST", "/auth/passkeys/challenge", platformtest.Body{"setup": "wrong", "name": "Anna"}, 422, nil)
	anna.Call("POST", "/auth/passkeys/challenge", platformtest.Body{"setup": platformtest.SetupCode, "name": "  "}, 400, nil)
	anna.Call("POST", "/auth/passkeys/challenge", platformtest.Body{"name": "Anna"}, 401, nil)
	var late platformtest.Challenged
	e.Anonymous().Call("POST", "/auth/passkeys/challenge", platformtest.Body{"setup": platformtest.SetupCode, "name": "Mallory"}, 200, &late)
	anna.Create(phone, platformtest.Body{"setup": platformtest.SetupCode, "name": " Anna "})
	if anna.User.Name != "Anna" {
		t.Fatalf("got %+v", anna.User)
	}
	e.Anonymous().Call("POST", "/auth/passkeys", platformtest.Created{Created: passkeytest.New(site).Create(late.Challenge), Name: ""}, 422, nil)
	e.Anonymous().Call("POST", "/auth/passkeys/challenge", platformtest.Body{"setup": platformtest.SetupCode, "name": "Mallory"}, 404, nil)
	anna.Call("GET", "/auth/options", nil, 200, &options)
	if options.Setup {
		t.Error("setup is still open")
	}
	e.Anonymous().Call("GET", "/auth/login", nil, 404, nil) // there's no provider

	// Signing in takes the passkey.
	again := e.Anonymous()
	again.SignIn(phone, 200)
	again.Call("GET", "/api/me", nil, 200, &again.User)
	if again.User != anna.User {
		t.Errorf("got %+v, want %+v", again.User, anna.User)
	}
	e.Anonymous().SignIn(passkeytest.New(site), 422)
	thief := passkeytest.New(site)
	thief.ID = phone.ID
	e.Anonymous().SignIn(thief, 422)

	// An answer works once.
	var ch platformtest.Challenged
	again.Call("POST", "/auth/passkeys/signin/challenge", nil, 200, &ch)
	answer := phone.Use(ch.Challenge)
	e.Anonymous().Call("POST", "/auth/passkeys/signin", answer, 200, nil)
	e.Anonymous().Call("POST", "/auth/passkeys/signin", answer, 422, nil)

	// An invitation makes one account, and lets it in.
	anna.Sync(platformtest.Write("list", "list-aaa", "list-aaa", "Food"))
	events := anna.Listen("tablet")
	token := anna.Invite("list-aaa")
	bert := e.Anonymous()
	var preview platform.InvitePreview
	bert.Call("GET", "/auth/invites/"+token, nil, 200, &preview)
	if preview.Name != "Food" || preview.InvitedBy != "Anna" {
		t.Errorf("got %+v", preview)
	}
	e.Anonymous().Call("POST", "/auth/passkeys/challenge", platformtest.Body{"invite": token, "name": "Carl"}, 200, &late)
	if joined := bert.Create(passkeytest.New(site), platformtest.Body{"invite": token, "name": "Bert"}); joined.Scope != "list-aaa" || joined.Type != "list" {
		t.Errorf("got %+v", joined)
	}
	platformtest.WantEvent(t, events, "someone joining")
	if res := bert.Sync(); len(res.Scopes) != 1 || res.Scopes[0].Role != platform.Editor {
		t.Errorf("got %+v", res.Scopes)
	}
	e.Anonymous().Call("POST", "/auth/passkeys", platformtest.Created{Created: passkeytest.New(site).Create(late.Challenge), Name: ""}, 422, nil)
	e.Anonymous().Call("GET", "/auth/invites/"+token, nil, 404, nil)
	e.Anonymous().Call("POST", "/auth/passkeys/challenge", platformtest.Body{"invite": "made up", "name": "Carl"}, 404, nil)
}

func TestPasskeysOfAnAccount(t *testing.T) {
	e := newEnv(t, platformtest.WithPasskeys(false))
	site := e.Site
	phone, laptop, tablet := passkeytest.New(site), passkeytest.New(site), passkeytest.New(site)
	anna := e.Anonymous()
	anna.Create(phone, platformtest.Body{"setup": platformtest.SetupCode, "name": "Anna"})
	list := func(want int) (out []platform.Passkey) {
		t.Helper()
		anna.Call("GET", "/auth/passkeys", nil, 200, &out)
		if len(out) != want {
			t.Fatalf("got %+v, want %d", out, want)
		}
		return out
	}
	path := func(d *passkeytest.Device) string { return "/auth/passkeys/" + d.ID.String() }
	list(1)
	anna.Call("DELETE", path(phone), nil, 422, nil)
	list(1)

	// Another one, on a device that's signed in.
	anna.Create(laptop, platformtest.Body{})
	list(2)
	var ch platformtest.Challenged
	anna.Call("POST", "/auth/passkeys/challenge", platformtest.Body{}, 200, &ch)
	if len(ch.Known) != 2 {
		t.Errorf("got %+v", ch)
	}
	e.Anonymous().Call("POST", "/auth/passkeys", platformtest.Created{Created: tablet.Create(ch.Challenge), Name: ""}, 422, nil) // by someone else
	anna.Call("POST", "/auth/passkeys/challenge", platformtest.Body{}, 200, &ch)
	anna.Call("POST", "/auth/passkeys", platformtest.Created{Created: laptop.Create(ch.Challenge), Name: ""}, 400, nil) // it exists

	// And one on a device that isn't, by a link that works once.
	var link struct{ Token string }
	e.Anonymous().Call("POST", "/auth/links", nil, 401, nil)
	anna.Call("POST", "/auth/links", nil, 200, &link)
	other := e.Anonymous()
	other.Call("GET", "/auth/links/"+link.Token, nil, 200, nil)
	other.Create(tablet, platformtest.Body{"link": link.Token})
	if other.User != anna.User {
		t.Errorf("got %+v, want %+v", other.User, anna.User)
	}
	e.Anonymous().Call("GET", "/auth/links/"+link.Token, nil, 404, nil)
	e.Anonymous().Call("POST", "/auth/passkeys/challenge", platformtest.Body{"link": link.Token}, 404, nil)
	list(3)

	// Removing one signs out what used it, and nothing else. A link that it
	// made just before is no way back in.
	other.Call("POST", "/auth/links", nil, 200, &link)
	anna.Call("DELETE", path(tablet), nil, 204, nil)
	other.Call("GET", "/api/me", nil, 401, nil)
	other.Call("GET", "/auth/links/"+link.Token, nil, 404, nil)
	other.SignIn(tablet, 422)
	list(2)

	// Other people's passkeys are out of reach.
	anna.Sync(platformtest.Write("list", "list-aaa", "list-aaa", "Food"))
	bert, berts := e.Anonymous(), passkeytest.New(site)
	bert.Create(berts, platformtest.Body{"invite": anna.Invite("list-aaa"), "name": "Bert"})
	bert.Call("DELETE", path(phone), nil, 404, nil)
	e.Anonymous().Call("DELETE", path(phone), nil, 401, nil)
	e.Anonymous().Call("GET", "/auth/passkeys", nil, 401, nil)
	// A passkey only signs in the user it was made for.
	berts.User = anna.User.ID
	e.Anonymous().SignIn(berts, 422)
}

func TestPasskeysNextToAProvider(t *testing.T) {
	e := newEnv(t, platformtest.WithPasskeys(true))
	site := e.Site
	anna := e.Login("Anna")
	id := anna.User.ID
	phone := passkeytest.New(site)
	anna.Create(phone, platformtest.Body{})
	again := e.Anonymous()
	again.SignIn(phone, 200)
	again.Call("GET", "/api/me", nil, 200, &again.User)
	if again.User.ID != id || again.User.Email != "anna@example.com" {
		t.Errorf("got %+v", again.User)
	}
	// The provider still lets them in, so this isn't the only way.
	anna.Call("DELETE", "/auth/passkeys/"+phone.ID.String(), nil, 204, nil)
	anna.Call("GET", "/api/me", nil, 200, nil)
}

func TestPasskeysAreOffByDefault(t *testing.T) {
	c := newEnv(t).Anonymous()
	var options struct{ Provider, Passkeys, Setup bool }
	c.Call("GET", "/auth/options", nil, 200, &options)
	if !options.Provider || options.Passkeys || options.Setup {
		t.Errorf("got %+v", options)
	}
	c.Call("POST", "/auth/passkeys/signin/challenge", nil, 404, nil)
}
