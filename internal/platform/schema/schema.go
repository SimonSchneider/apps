// Package schema is what apps declare their synced entity types with. The server
// validates writes against them, and TypeScript renders them for the web app.
package schema

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"unicode/utf16"
)

// Kind is the type of a field's value. Every field may also be null, which
// means "back to the default".
type Kind string

const (
	String Kind = "string" // default ""
	Number Kind = "number" // default null
	Bool   Kind = "bool"   // default false
	Ref    Kind = "ref"    // id of another entity, default null
)

// DeletedField is implicit on every type. Deleting is an ordinary field write,
// so it is resolved like any other edit.
const DeletedField = "deleted"

// HouseholdType is the one root type that other scopes can be shared with, in
// apps that have it.
const HouseholdType = "household"

const defaultMaxLength = 500

// Length is how long a string is for the web app, in UTF-16 units.
func Length(s string) int { return len(utf16.Encode([]rune(s))) }

// Field is one independently merged value.
type Field struct {
	Name string
	Kind Kind
	Max  int // longest string in UTF-16 units, 0 means 500
	// Merge is what happens if two people change the value without knowing of
	// each other's change. By default the last one wins, and that's all.
	Merge Merge
	// From names the field that this one is worked out from. The two are always
	// written together. If the other is merged into something new, this one is
	// cleared, and the app works it out again.
	From string
}

// Merge is a way to combine two changes to one value. When that's not
// possible, the last write wins, and the other one is kept as an "overwritten".
type Merge string

const (
	Words   Merge = "words"   // a line of text: changes to different words are combined
	Prose   Merge = "prose"   // longer text: what both add in the same place is kept too
	Amounts Merge = "amounts" // what was added or taken away is, as in "500 g"
	Keep    Merge = "keep"    // can't be combined
)

// MaxLength is the longest string the field accepts.
func (f Field) MaxLength() int {
	if f.Max == 0 {
		return defaultMaxLength
	}
	return f.Max
}

// Type is a synced entity type.
//
// Entities live in a scope, the unit of sharing. A Root type creates its own
// scope: a list is the root of the scope holding the list's items. All other
// entities belong to the scope named when they are created, and never move.
type Type struct {
	Name   string
	Root   bool
	Fields []Field
	// PartOf names the field with the entity that this is a line of. If someone
	// deletes a line that someone else changes, the change is kept as an
	// "overwritten".
	PartOf string
}

// Set is all of an app's synced types. Fields and types may be added freely, but
// never renamed, removed or given another kind: devices can hold old edits.
type Set []Type

// Lookup finds a type by name.
func (s Set) Lookup(name string) (Type, bool) {
	for _, t := range s {
		if t.Name == name {
			return t, true
		}
	}
	return Type{}, false
}

// Validate checks a partial set of field values.
func (t Type) Validate(values map[string]json.RawMessage) error {
	if len(values) == 0 {
		return fmt.Errorf("%s: no fields", t.Name)
	}
	for name, raw := range values {
		f, ok := t.field(name)
		if !ok {
			return fmt.Errorf("%s: unknown field %q", t.Name, name)
		}
		if err := f.validate(raw); err != nil {
			return fmt.Errorf("%s.%s: %w", t.Name, name, err)
		}
	}
	return nil
}

// Combines reports whether edits to the type can need the values from before.
func (t Type) Combines() bool {
	return t.PartOf != "" || slices.ContainsFunc(t.Fields, func(f Field) bool { return f.Merge != "" })
}

// Field returns how a field is declared.
func (t Type) Field(name string) Field {
	f, _ := t.field(name)
	return f
}

func (t Type) field(name string) (Field, bool) {
	if name == DeletedField {
		return Field{Name: DeletedField, Kind: Bool}, true
	}
	for _, f := range t.Fields {
		if f.Name == name {
			return f, true
		}
	}
	return Field{}, false
}

func (f Field) validate(raw json.RawMessage) error {
	if len(raw) == 0 {
		return fmt.Errorf("missing value")
	}
	if bytes.Equal(raw, []byte("null")) {
		return nil
	}
	switch f.Kind {
	case String, Ref:
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			return fmt.Errorf("want a string")
		}
		if n := Length(s); n > f.MaxLength() {
			return fmt.Errorf("too long: %d characters, at most %d", n, f.MaxLength())
		}
	case Number:
		var n float64
		if err := json.Unmarshal(raw, &n); err != nil {
			return fmt.Errorf("want a number")
		}
	case Bool:
		var b bool
		if err := json.Unmarshal(raw, &b); err != nil {
			return fmt.Errorf("want a boolean")
		}
	default:
		return fmt.Errorf("unhandled kind %q", f.Kind)
	}
	return nil
}
