package store_test

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

type fixture struct {
	*platformtest.Fixture
	*platform.Store
	path string
}

func newFixture(t *testing.T) *fixture {
	path := filepath.Join(t.TempDir(), "test 1.db")
	s, err := platformtest.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{Fixture: platformtest.NewFixture(t, s), Store: s, path: path}
	t.Cleanup(func() { f.Store.Close() })
	return f
}

// reopen starts over with a database, as when the server restarts.
func (f *fixture) reopen(path string) {
	f.Helper()
	f.Must(f.Store.Close())
	s, err := platformtest.Open(path)
	f.Must(err)
	f.Store, f.Shared = s, s
}

func TestReopenKeepsData(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`))
	f.reopen(f.path)
	fresh := f.Device(a.User)
	fresh.Sync()
	fresh.Want("list-aaa")
}

func TestSyncMergesFields(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	phone := f.Device(a.User)
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`), f.Op("listItem", "list-aaa", "item-milk", `{"name":"Milk"}`))
	phone.Sync()
	phone.Want("list-aaa", "item-milk")

	// Both edit offline, and the older edits arrive last.
	older, check := f.Op("listItem", "list-aaa", "item-milk", `{"name":"Soy milk"}`), f.Op("listItem", "list-aaa", "item-milk", `{"checked":true}`)
	newer := f.Op("listItem", "list-aaa", "item-milk", `{"name":"Oat milk"}`)
	a.Push(newer)
	phone.Push(older, check)
	a.Sync()
	for name, d := range map[string]*platformtest.Device{"laptop": a, "phone": phone} {
		if got := platformtest.JSON(d.Entities["item-milk"].Fields); got != `{"checked":true,"name":"Oat milk"}` {
			t.Errorf("%s has %s", name, got)
		}
	}
}

func TestSyncIsIdempotent(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	ops := []platform.Op{f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`), f.Op("listItem", "list-aaa", "item-milk", `{"name":"Milk"}`)}
	a.Push(ops...)
	before := a.Cursors["list-aaa"]
	a.Push(ops...)
	if a.Cursors["list-aaa"] != before {
		t.Fatal("a retry counted as a change")
	}
}

func TestSyncPages(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	want := []string{}
	for l := range 3 {
		list := fmt.Sprintf("list-%04d", l)
		ops := []platform.Op{f.Op("list", list, list, `{"name":"Food"}`)}
		want = append(want, list)
		for i := range 450 {
			id := fmt.Sprintf("item-%d-%04d", l, i)
			ops = append(ops, f.Op("listItem", list, id, `{"name":"x"}`))
			want = append(want, id)
		}
		a.Push(ops...)
	}
	a.Want(want...)
	fresh := f.Device(a.User)
	fresh.Sync()
	fresh.Want(want...)
}

func TestDeletedEntities(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	phone := f.Device(a.User)
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`), f.Op("listItem", "list-aaa", "item-milk", `{"name":"Milk"}`))
	phone.Sync()
	a.Push(f.Op("listItem", "list-aaa", "item-milk", `{"deleted":true}`))
	phone.Sync()
	phone.Want("list-aaa")
	fresh := f.Device(a.User)
	fresh.Sync()
	if _, ok := fresh.Entities["item-milk"]; ok {
		t.Error("a new device was sent something deleted long ago")
	}
	a.Push(f.Op("listItem", "list-aaa", "item-milk", `{"deleted":false}`))
	fresh.Sync()
	fresh.Want("list-aaa", "item-milk")
}

func TestRejections(t *testing.T) {
	f := newFixture(t)
	a, b := f.User("anna"), f.User("bert")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`), f.Op("listItem", "list-aaa", "item-milk", `{"name":"Milk"}`))
	b.Push(f.Op("list", "list-bbb", "list-bbb", `{"name":"Tools"}`))

	b.WantRejected(platform.RejectedForbidden, f.Op("listItem", "list-aaa", "item-milk", `{"name":"Poison"}`))
	b.WantRejected(platform.RejectedForbidden, f.Op("list", "list-aaa", "list-aaa", `{"name":"Mine now"}`))
	b.WantRejected(platform.RejectedForbidden, f.Op("listItem", "list-zzz", "item-new0", `{"name":"x"}`))
	b.WantRejected(platform.RejectedConflict, f.Op("listItem", "list-bbb", "item-milk", `{"name":"Stolen"}`))
	a.WantRejected(platform.RejectedInvalid, f.Op("nope", "list-aaa", "item-new0", `{"name":"x"}`))
	a.WantRejected(platform.RejectedInvalid, f.Op("listItem", "list-aaa", "item-new0", `{"nope":"x"}`))
	a.WantRejected(platform.RejectedInvalid, f.Op("listItem", "list-aaa", "list-aaa", `{"name":"x"}`))
	a.WantRejected(platform.RejectedInvalid, f.Op("list", "list-aaa", "item-new0", `{"name":"x"}`))
	unknown := f.Op("list", "list-zzz", "list-zzz", `{"name":"x"}`)
	unknown.Create = false
	a.WantRejected(platform.RejectedForbidden, unknown)
	bad := f.Op("listItem", "list-aaa", "item-new0", `{"name":"x"}`)
	bad.Stamp = "zzz"
	a.WantRejected(platform.RejectedInvalid, bad)

	// One bad op doesn't hold up the others.
	got := a.Sync(bad, f.Op("listItem", "list-aaa", "item-good", `{"name":"x"}`))
	if !slices.Equal(got, []platform.Rejection{platform.RejectedInvalid, platform.Accepted}) {
		t.Fatal(got)
	}
	a.Want("list-aaa", "item-milk", "item-good")
	if got := string(a.Entities["item-milk"].Fields["name"]); got != `"Milk"` {
		t.Fatal("milk became", got)
	}
}

func TestFutureStampsAreBroughtBack(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`))
	far := func(name string) platform.Op {
		op := f.Op("list", "list-aaa", "list-aaa", `{"name":"`+name+`"}`)
		op.Stamp = "0fffffffffff0000-testtest"
		return op
	}
	a.Push(far("one"), far("two"))
	if got := string(a.Entities["list-aaa"].Fields["name"]); got != `"two"` {
		t.Fatal("the later of two edits lost, got", got)
	}
	f.Fixture.Clock = time.Now().Add(time.Second).UnixMilli()
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"three"}`))
	if got := string(a.Entities["list-aaa"].Fields["name"]); got != `"three"` {
		t.Fatal("a wrong clock blocks later edits, got", got)
	}
}

func TestSharingAndRevoking(t *testing.T) {
	f := newFixture(t)
	a, b := f.User("anna"), f.User("bert")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`), f.Op("listItem", "list-aaa", "item-milk", `{"name":"Milk"}`),
		f.Op("list", "list-priv", "list-priv", `{"name":"Secret"}`))
	b.Sync()
	b.Want()

	f.Join(a, b, "list-aaa", platform.Editor)
	b.Push(f.Op("listItem", "list-aaa", "item-eggs", `{"name":"Eggs"}`))
	b.Want("list-aaa", "item-milk", "item-eggs")
	if n := b.Scopes["list-aaa"].Members; n != 2 {
		t.Error("members:", n)
	}
	b.WantRejected(platform.RejectedForbidden, f.Op("list", "list-aaa", "list-aaa", `{"deleted":true}`))

	_, err := f.SetMemberRole(f.Context(), a.User, "list-aaa", b.User, platform.Viewer)
	f.Must(err)
	b.WantRejected(platform.RejectedForbidden, f.Op("listItem", "list-aaa", "item-eggs", `{"checked":true}`))
	b.Want("list-aaa", "item-milk", "item-eggs")

	affected, err := f.RemoveMember(f.Context(), a.User, "list-aaa", b.User)
	f.Must(err)
	if !slices.Contains(affected, b.User) || !slices.Contains(affected, a.User) {
		t.Error("not everyone is told about the change:", affected)
	}
	a.Push(f.Op("listItem", "list-aaa", "item-wine", `{"name":"Surprise"}`))
	b.Sync()
	b.Want()
	b.WantRejected(platform.RejectedForbidden, f.Op("listItem", "list-aaa", "item-eggs", `{"checked":true}`))

	// Getting access back brings everything, not just what is new.
	f.Join(a, b, "list-aaa", platform.Viewer)
	b.Sync()
	b.Want("list-aaa", "item-milk", "item-eggs", "item-wine")
}

func TestHouseholds(t *testing.T) {
	f := newFixture(t)
	a, b, c := f.User("anna"), f.User("bert"), f.User("cleo")
	a.Push(f.Op("household", "home-aaa", "home-aaa", `{"name":"Home"}`))
	list := f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`)
	list.Household = "home-aaa"
	a.Push(list)
	f.Join(a, b, "home-aaa", platform.Editor)
	f.Join(a, c, "home-aaa", platform.Viewer)

	b.Push(f.Op("listItem", "list-aaa", "item-milk", `{"name":"Milk"}`))
	b.Want("home-aaa", "list-aaa", "item-milk")
	if got := b.Scopes["list-aaa"]; got.Role != platform.Editor || got.Members != 3 || !slices.Equal(got.Households, []string{"home-aaa"}) {
		t.Errorf("bert sees %+v", got)
	}
	c.WantRejected(platform.RejectedForbidden, f.Op("listItem", "list-aaa", "item-milk", `{"checked":true}`))
	c.Want("home-aaa", "list-aaa", "item-milk")

	// Leaving the household takes its lists along, except those shared directly.
	f.Join(a, c, "list-aaa", platform.Viewer)
	for _, d := range []*platformtest.Device{b, c} {
		_, err := f.RemoveMember(f.Context(), d.User, "home-aaa", d.User)
		f.Must(err)
		d.Sync()
	}
	b.Want()
	c.Want("list-aaa", "item-milk")

	// Sharing with a household you aren't in isn't possible, in either way.
	b.Push(f.Op("list", "list-bbb", "list-bbb", `{"name":"Tools"}`))
	_, err := f.ShareWithHousehold(f.Context(), b.User, "list-bbb", "home-aaa", platform.Editor)
	f.WantErr(err, platform.ErrNotFound)
	sneaky := f.Op("list", "list-ccc", "list-ccc", `{"name":"Junk"}`)
	sneaky.Household = "home-aaa"
	b.Push(sneaky)
	a.Sync()
	a.Want("home-aaa", "list-aaa", "item-milk")
	_, err = f.ShareWithHousehold(f.Context(), a.User, "home-aaa", "home-aaa", platform.Editor)
	f.WantErr(err, platform.ErrInvalid)

	_, err = f.UnshareWithHousehold(f.Context(), a.User, "list-aaa", "home-aaa")
	f.Must(err)
	f.Join(a, b, "home-aaa", platform.Editor)
	b.Sync()
	b.Want("home-aaa", "list-bbb", "list-ccc")
}

func TestDeletingAScope(t *testing.T) {
	f := newFixture(t)
	a, b := f.User("anna"), f.User("bert")
	a.Push(f.Op("household", "home-aaa", "home-aaa", `{"name":"Home"}`))
	f.Join(a, b, "home-aaa", platform.Editor)
	list := f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`)
	list.Household = "home-aaa"
	a.Push(list)
	b.Sync()
	b.Want("home-aaa", "list-aaa")

	_, affected, err := f.Sync(f.Context(), a.User, platform.SyncRequest{Ops: []platform.Op{f.Op("household", "home-aaa", "home-aaa", `{"deleted":true}`)}})
	f.Must(err)
	if !slices.Contains(affected, b.User) {
		t.Error("bert isn't told")
	}
	b.Sync()
	b.Want()
	a.Sync()
	a.Want("list-aaa") // its owner keeps the list
	a.WantRejected(platform.RejectedForbidden, f.Op("household", "home-aaa", "home-aaa", `{"name":"Back"}`))
}

func TestInvites(t *testing.T) {
	f := newFixture(t)
	ctx := f.Context()
	a, b, c := f.User("anna"), f.User("bert"), f.User("cleo")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`))

	_, err := f.CreateInvite(ctx, b.User, "list-aaa", platform.Editor)
	f.WantErr(err, platform.ErrNotFound)
	token, err := f.CreateInvite(ctx, a.User, "list-aaa", platform.Editor)
	f.Must(err)
	p, err := f.PreviewInvite(ctx, token)
	f.Must(err)
	if want := (platform.InvitePreview{Scope: "list-aaa", Type: "list", Name: "Food", Role: platform.Editor, InvitedBy: "anna"}); p != want {
		t.Errorf("got %+v", p)
	}
	// Opening your own link doesn't use it up or change your role.
	_, _, err = f.AcceptInvite(ctx, a.User, token)
	f.Must(err)
	_, _, err = f.AcceptInvite(ctx, b.User, token)
	f.Must(err)
	_, _, err = f.AcceptInvite(ctx, c.User, token)
	f.WantErr(err, platform.ErrNotFound)
	_, err = f.CreateInvite(ctx, b.User, "list-aaa", platform.Owner)
	f.WantErr(err, platform.ErrForbidden)

	token, err = f.CreateInvite(ctx, a.User, "list-aaa", platform.Editor)
	f.Must(err)
	sharing, err := f.Sharing(ctx, a.User, "list-aaa")
	f.Must(err)
	if len(sharing.Members) != 2 || len(sharing.Invites) != 1 {
		t.Fatalf("got %+v", sharing)
	}
	if s, err := f.Sharing(ctx, b.User, "list-aaa"); err != nil || len(s.Invites) != 0 {
		t.Errorf("an editor sees invites: %+v %v", s, err)
	}
	f.Must(f.DeleteInvite(ctx, a.User, "list-aaa", sharing.Invites[0].ID))
	_, err = f.PreviewInvite(ctx, token)
	f.WantErr(err, platform.ErrNotFound)

	token, err = f.CreateInvite(ctx, a.User, "list-aaa", platform.Editor)
	f.Must(err)
	f.Now = func() time.Time { return time.Now().Add(platform.InviteTTL + time.Second) }
	_, _, err = f.AcceptInvite(ctx, c.User, token)
	f.WantErr(err, platform.ErrNotFound)
}

func TestInviteStopsWorkingWithItsMaker(t *testing.T) {
	f := newFixture(t)
	a, b, c := f.User("anna"), f.User("bert"), f.User("cleo")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`))
	f.Join(a, b, "list-aaa", platform.Owner)
	token, err := f.CreateInvite(f.Context(), b.User, "list-aaa", platform.Editor)
	f.Must(err)
	_, err = f.RemoveMember(f.Context(), a.User, "list-aaa", b.User)
	f.Must(err)
	_, _, err = f.AcceptInvite(f.Context(), c.User, token)
	f.WantErr(err, platform.ErrNotFound)
}

func TestLastOwnerStays(t *testing.T) {
	f := newFixture(t)
	a, b := f.User("anna"), f.User("bert")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`))
	f.Join(a, b, "list-aaa", platform.Editor)
	_, err := f.RemoveMember(f.Context(), a.User, "list-aaa", a.User)
	f.WantErr(err, platform.ErrLastOwner)
	_, err = f.SetMemberRole(f.Context(), a.User, "list-aaa", a.User, platform.Editor)
	f.WantErr(err, platform.ErrLastOwner)
	_, err = f.SetMemberRole(f.Context(), a.User, "list-aaa", b.User, platform.Owner)
	f.Must(err)
	_, err = f.RemoveMember(f.Context(), a.User, "list-aaa", a.User)
	f.Must(err)
}

func TestRestoredBackupResetsDevices(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	a.Push(f.Op("list", "list-aaa", "list-aaa", `{"name":"Food"}`))
	a.Cursors["list-aaa"] = 1000
	a.Entities["item-gone"] = platform.Entity{ID: "item-gone", Scope: "list-aaa"}
	a.Sync()
	a.Want("list-aaa")
}

func TestSessions(t *testing.T) {
	f := newFixture(t)
	a := f.User("anna")
	token, err := f.CreateSession(f.Context(), a.User, time.Hour)
	f.Must(err)
	u, _, err := f.Session(f.Context(), token)
	f.Must(err)
	if u.ID != a.User || u.Name != "anna" {
		t.Fatalf("got %+v", u)
	}
	_, _, err = f.Session(f.Context(), strings.ToLower(token))
	f.WantErr(err, platform.ErrNotFound)
	f.Now = func() time.Time { return time.Now().Add(2 * time.Hour) }
	_, _, err = f.Session(f.Context(), token)
	f.WantErr(err, platform.ErrNotFound)
	f.Now = time.Now
	f.Must(f.DeleteSession(f.Context(), token))
	_, _, err = f.Session(f.Context(), token)
	f.WantErr(err, platform.ErrNotFound)
}

func TestSyncCursorsAreOpaqueAndReusable(t *testing.T) {
	f := newFixture(t)
	d := f.User("shopper")
	const list = "list-list-1"
	d.Push(f.Op("list", list, list, `{"name":"Groceries"}`))
	cursor := d.Cursors[list]
	if cursor < 1<<52 || cursor >= 1<<53 {
		t.Fatalf("cursor %d is outside the safe range", cursor)
	}
	again, _, err := f.Sync(f.Context(), d.User, platform.SyncRequest{Cursors: d.Cursors})
	f.Must(err)
	if len(again.Changes) != 0 || again.Scopes[0].Reset || again.Scopes[0].Cursor != cursor {
		t.Fatalf("an unchanged list sent a new snapshot: %+v", again)
	}
	// Before the upgrade this device would have the raw sequence number 1.
	d.Cursors[list] = 1
	d.Entities["item-gone"] = platform.Entity{ID: "item-gone", Scope: list}
	d.Sync()
	d.Want(list)
	if !d.Scopes[list].Reset {
		t.Error("an unrecognized old cursor needs a full snapshot")
	}
	// An old cursor can be discarded safely once new changes arrive.
	f.Now = func() time.Time { return time.Now().Add(91 * 24 * time.Hour) }
	other := f.Device(d.User)
	other.Push(f.Op("listItem", list, "item-salt", `{"name":"Salt"}`))
	d.Sync()
	d.Want(list, "item-salt")
	if !d.Scopes[list].Reset {
		t.Error("an expired cursor needs a full snapshot")
	}
}
