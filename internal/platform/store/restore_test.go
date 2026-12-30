//go:build !js

package store_test

import (
	"testing"

	"github.com/simonschneider/apps/internal/platform/database"
)

func TestRestoreWithReusedSequence(t *testing.T) {
	f := newFixture(t)
	d := f.User("shopper")
	const list = "list-list-1"
	d.Push(f.Op("list", list, list, `{"name":"Groceries"}`))
	backup := t.TempDir() + "/snapshot.db"
	f.Must(database.Backup(f.Context(), f.path, backup))
	d.Push(f.Op("listItem", list, "item-coffee", `{"name":"Coffee"}`))
	other := f.Device(d.User)
	other.Sync()
	f.reopen(backup)
	// A different device makes the first change after the restore.
	fresh := f.Device(d.User)
	fresh.Push(f.Op("listItem", list, "item-butter", `{"name":"Butter"}`))
	fresh.Want(list, "item-butter")
	d.Sync()
	d.Sync()
	d.Want(list, "item-butter")
	// Also cover a server that has moved past the stale cursor. A device
	// carrying an unsent local change should keep it while rebuilding its view.
	fresh.Push(f.Op("listItem", list, "item-salt", `{"name":"Salt"}`))
	other.Push(f.Op("listItem", list, "item-milk", `{"name":"Milk"}`))
	other.Want(list, "item-butter", "item-salt", "item-milk")
	fresh.Sync()
	fresh.Want(list, "item-butter", "item-salt", "item-milk")
}
