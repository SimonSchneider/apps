package platformtest

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/simonschneider/apps/internal/platform/store"
)

// Fixture tests a store. An app's own tests embed it next to the app's store.
type Fixture struct {
	*testing.T
	// Shared is the shared part of the app's store.
	Shared *store.Store
	// Clock is the time of the last edit, in milliseconds.
	Clock int64
}

// NewFixture is for a store that has just been opened.
func NewFixture(t *testing.T, s *store.Store) *Fixture {
	// Edits would come after what the server does next, if it were any later.
	return &Fixture{T: t, Shared: s, Clock: time.Now().Add(-time.Second).UnixMilli()}
}

// Must ends the test if there's an error.
func (f *Fixture) Must(err error) {
	f.Helper()
	if err != nil {
		f.Fatal(err)
	}
}

// WantErr ends the test unless it's this error.
func (f *Fixture) WantErr(got, want error) {
	f.Helper()
	if !errors.Is(got, want) {
		f.Fatalf("got error %v, want %v", got, want)
	}
}

// Device is a simplified web app: it remembers cursors and entities.
type Device struct {
	f        *Fixture
	User     string
	Cursors  map[string]int64
	Entities map[string]store.Entity
	Scopes   map[string]store.ScopeState
}

// User returns a device of a new user, or of the one with this name.
func (f *Fixture) User(name string) *Device {
	f.Helper()
	u, err := f.Shared.UpsertUser(f.Context(), "https://id.example.com", name, name, name+"@example.com")
	f.Must(err)
	return f.Device(u.ID)
}

// Device returns another device of a user.
func (f *Fixture) Device(user string) *Device {
	return &Device{f: f, User: user, Cursors: map[string]int64{}, Entities: map[string]store.Entity{}}
}

// Op makes an edit, a millisecond after the one before.
func (f *Fixture) Op(typ, scope, id, fields string) store.Op {
	f.Helper()
	f.Clock++
	op := store.Op{Type: typ, Scope: scope, ID: id, Stamp: fmt.Sprintf("%012x0000-testtest", f.Clock)}
	f.Must(json.Unmarshal([]byte(fields), &op.Fields))
	op.Create = scope == id && !strings.Contains(fields, "deleted")
	return op
}

// Sync sends edits, and takes in what is new.
func (d *Device) Sync(ops ...store.Op) []store.Rejection {
	d.f.Helper()
	var results []store.Rejection
	for {
		res, _, err := d.f.Shared.Sync(d.f.Context(), d.User, store.SyncRequest{Ops: ops, Cursors: d.Cursors})
		d.f.Must(err)
		results = append(results, res.Results...)
		d.Cursors, d.Scopes = map[string]int64{}, map[string]store.ScopeState{}
		for _, s := range res.Scopes {
			d.Cursors[s.ID], d.Scopes[s.ID] = s.Cursor, s
			if s.Reset {
				maps.DeleteFunc(d.Entities, func(_ string, e store.Entity) bool { return e.Scope == s.ID })
			}
		}
		for _, e := range res.Changes {
			d.Entities[e.ID] = e
		}
		maps.DeleteFunc(d.Entities, func(_ string, e store.Entity) bool { _, ok := d.Scopes[e.Scope]; return !ok })
		if !res.More {
			return results
		}
		ops = nil
	}
}

// Push sends edits that have to be accepted.
func (d *Device) Push(ops ...store.Op) {
	d.f.Helper()
	for i, r := range d.Sync(ops...) {
		if r != store.Accepted {
			d.f.Fatalf("op %d (%s %s) was rejected: %s", i, ops[i].Type, ops[i].ID, r)
		}
	}
}

// WantRejected sends an edit that has to be rejected.
func (d *Device) WantRejected(want store.Rejection, op store.Op) {
	d.f.Helper()
	if got := d.Sync(op); got[0] != want {
		d.f.Fatalf("got %q, want %q for %s", got[0], want, JSON(op))
	}
}

// Want checks which entities the device has.
func (d *Device) Want(ids ...string) {
	d.f.Helper()
	got := []string{}
	for id, e := range d.Entities {
		if !store.IsTrue(e.Fields["deleted"]) {
			got = append(got, id)
		}
	}
	slices.Sort(got)
	slices.Sort(ids)
	if !slices.Equal(got, ids) {
		d.f.Fatalf("got %v, want %v", got, ids)
	}
}

// Join adds a user to a scope by way of an invitation.
func (f *Fixture) Join(owner, guest *Device, scope string, role store.Role) {
	f.Helper()
	token, err := f.Shared.CreateInvite(f.Context(), owner.User, scope, role)
	f.Must(err)
	_, _, err = f.Shared.AcceptInvite(f.Context(), guest.User, token)
	f.Must(err)
}

// From makes an edit by another device, that says what it started from.
func (f *Fixture) From(device, was string, op store.Op) store.Op {
	f.Helper()
	f.Must(json.Unmarshal([]byte(was), &op.Was))
	op.Stamp = strings.Replace(op.Stamp, "testtest", device, 1)
	return op
}

// WantField checks a field, as JSON.
func (d *Device) WantField(id, name, want string) {
	d.f.Helper()
	if got := string(d.Entities[id].Fields[name]); got != want {
		d.f.Errorf("%s of %s is %s, want %s", name, id, got, want)
	}
}

// Overwritten returns the edits that couldn't be combined with others.
func (d *Device) Overwritten() (out []store.Entity) {
	for _, e := range d.Entities {
		if e.Type == "overwritten" {
			out = append(out, e)
		}
	}
	return out
}

// JSON is for messages.
func JSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(b)
}
