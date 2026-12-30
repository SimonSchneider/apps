package store_test

import (
	"testing"

	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

const (
	bookID  = "book-book-1"
	stewID  = "stew-stew-1"
	onionID = "onion-onion"
)

// cook returns someone with a book that has a recipe.
func (f *fixture) cook() *platformtest.Device {
	f.Helper()
	d := f.User("anna")
	d.Push(
		f.Op("book", bookID, bookID, `{"name":"Weekdays"}`),
		f.Op("recipe", bookID, stewID, `{"title":"stew","servings":4}`),
		f.Op("ingredient", bookID, onionID, `{"recipe":"`+stewID+`","text":"1 onion","quantity":1,"name":"onion"}`),
	)
	return d
}

func TestOverwrittenIsKeptForEveryone(t *testing.T) {
	f := newFixture(t)
	anna, bert := f.cook(), f.User("bert")
	f.Join(anna, bert, bookID, platform.Editor)
	mine := f.From("annaanna", `{"text":"1 onion"}`, f.Op("ingredient", bookID, onionID, `{"text":"2 onion","quantity":2,"name":"onion"}`))
	bert.Push(f.From("bertbert", `{"text":"1 onion"}`, f.Op("ingredient", bookID, onionID, `{"text":"3 onion","quantity":3,"name":"onion"}`)))
	anna.Push(mine)
	anna.Push(mine) // the first answer got lost
	bert.Sync()
	for _, d := range []*platformtest.Device{anna, bert} {
		d.WantField(onionID, "text", `"3 onion"`)
		d.WantField(onionID, "quantity", `3`)
		found := d.Overwritten()
		if len(found) != 1 {
			t.Fatalf("kept %d, want 1", len(found))
		}
		for name, want := range map[string]string{"about": stewID, "entity": onionID, "kind": "ingredient", "field": "text", "value": "2 onion"} {
			if got := platform.Text(found[0], name); got != want {
				t.Errorf("%s is %q, want %q", name, got, want)
			}
		}
	}
}

func TestAddingCountsOnce(t *testing.T) {
	f := newFixture(t)
	anna := f.User("anna")
	const list, item = "list-list-1", "item-item-1"
	anna.Push(f.Op("list", list, list, `{"name":"Food"}`), f.Op("listItem", list, item, `{"name":"Potatis","quantity":"500 g"}`))
	add := func(device, sum, added string) platform.Op {
		op := f.From(device, `{"quantity":"500 g"}`, f.Op("listItem", list, item, `{"quantity":"`+sum+`"}`))
		op.Add = platform.Encode(map[string]any{"quantity": added})
		return op
	}
	a, b := add("phoneaaa", "800 g", "300 g"), add("phonebbb", "1500 g", "1000 g")
	anna.Push(a, b)
	anna.Push(a, b)
	anna.WantField(item, "quantity", `"1800 g"`)
	if n := len(anna.Overwritten()); n != 0 {
		t.Errorf("kept %d", n)
	}
	b.Stamp, b.Was = a.Stamp[:16]+"-phoneccc", platform.Encode(map[string]any{"quantity": 3})
	anna.WantRejected(platform.RejectedInvalid, b)
}

func TestEqualAdditionsCountOnceEach(t *testing.T) {
	f := newFixture(t)
	d := f.User("cook")
	const list, item = "list-list-1", "item-item-1"
	d.Push(f.Op("list", list, list, `{"name":"Groceries"}`), f.Op("listItem", list, item, `{"name":"Potatis","quantity":"500 g"}`))
	add := func(device string) platform.Op {
		o := f.From(device, `{"quantity":"500 g"}`, f.Op("listItem", list, item, `{"quantity":"800 g"}`))
		o.Add = platform.Encode(map[string]any{"quantity": "300 g"})
		return o
	}
	a, b := add("phoneaaa"), add("phonebbb")
	d.Push(a, b)
	d.WantField(item, "quantity", `"1100 g"`)
	d.Push(b, a)
	d.WantField(item, "quantity", `"1100 g"`)
}
