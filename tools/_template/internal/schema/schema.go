// Package schema declares every synced entity type.
//
// This is the only place a type is declared. The server validates writes
// against it, and `make generate` turns it into web/src/schema.gen.ts for the
// web app.
package schema

// What types are made of: Set, Field, String and so on.
import . "github.com/simonschneider/apps/internal/platform/schema"

// Types lists every synced type. Once people use the app, fields and types may
// be added freely, but never renamed, removed or given another kind: devices can
// hold old edits. docs/adding-data.md says how to choose them.
var Types = Set{
	// A list, which people can share. Its items are in its scope.
	{Name: "list", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
	}},
	{Name: "item", Fields: []Field{
		{Name: "text", Kind: String, Max: 500},
		{Name: "done", Kind: Bool},
		{Name: "createdAt", Kind: Number},
	}},
}
