// Package platformtest is for the tests of what the apps share, and helps the
// apps' own tests. It has a small app of its own, with something of everything
// that types can have.
package platformtest

import (
	"embed"

	"github.com/simonschneider/apps/internal/platform/auth"
	. "github.com/simonschneider/apps/internal/platform/schema"
	"github.com/simonschneider/apps/internal/platform/store"
)

// Migrations make all tables that the shared code can use. A new app starts
// with a copy, and may leave out what it says there.
//
//go:embed migrations/*.sql
var Migrations embed.FS

// Types are those of the small app. The web app's tests have them too, in
// web/platform/test/schema.gen.ts.
var Types = Set{
	{Name: HouseholdType, Root: true, Fields: []Field{{Name: "name", Kind: String, Max: 100}}},
	{Name: "list", Root: true, Fields: []Field{{Name: "name", Kind: String, Max: 100}}},
	{Name: "listItem", Fields: []Field{
		{Name: "name", Kind: String, Max: 200, Merge: Words},
		{Name: "checked", Kind: Bool},
		{Name: "createdAt", Kind: Number},
		{Name: "quantity", Kind: String, Max: 100, Merge: Amounts},
		{Name: "shop", Kind: Ref},
	}},
	{Name: "book", Root: true, Fields: []Field{{Name: "name", Kind: String, Max: 100}}},
	{Name: "recipe", Fields: []Field{
		{Name: "title", Kind: String, Max: 200, Merge: Words},
		{Name: "servings", Kind: Number, Merge: Keep},
		{Name: "notes", Kind: String, Max: 10000, Merge: Prose},
	}},
	{Name: "ingredient", PartOf: "recipe", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "text", Kind: String, Max: 500, Merge: Words},
		{Name: "quantity", Kind: Number, From: "text"},
		{Name: "name", Kind: String, Max: 200, From: "text"},
		{Name: "preparation", Kind: String, Max: 200, Merge: Words},
	}},
	{Name: "step", PartOf: "recipe", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "text", Kind: String, Max: 5000, Merge: Words},
	}},
	// Edits that couldn't be combined.
	{Name: "overwritten", Fields: []Field{
		{Name: "about", Kind: Ref},                // what it shows with: a recipe, item or meal
		{Name: "entity", Kind: Ref},               // whose field it was, such as an ingredient
		{Name: "kind", Kind: String, Max: 50},     // the type of that
		{Name: "field", Kind: String, Max: 50},    // its name
		{Name: "value", Kind: String, Max: 10000}, // numbers too, as text
		{Name: "at", Kind: Number},
	}},
}

// Open opens the small app's database.
func Open(path string) (*store.Store, error) {
	db, err := openDB(path)
	if err != nil {
		return nil, err
	}
	return store.New(db, Types, Migrations, nil)
}

// App signs people in to the small app.
var App = auth.App{ID: "test", Name: "Test", Texts: auth.Texts{
	Failed: "failed", Back: "back", Unreachable: "unreachable", Wrong: "wrong", Expired: "expired", Refused: "refused", Incomplete: "incomplete",
	Unnamed: "unnamed", UnknownPasskey: "unknown passkey", SetupCode: "wrong setup code", Late: "late", LastPasskey: "last passkey", BadPasskey: "bad passkey",
}}
