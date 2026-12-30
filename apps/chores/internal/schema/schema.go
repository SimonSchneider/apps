// Package schema declares every synced entity type.
//
// This is the only place a type is declared. The server validates writes
// against it, and `make generate` turns it into web/src/schema.gen.ts for the
// web app.
package schema

// What types are made of: Set, Field, String and so on.
import . "github.com/simonschneider/apps/internal/platform/schema"

// Types lists every synced type. Fields and types may be added freely, but
// never renamed, removed or given another kind: devices can hold old edits.
//
// Days are text such as "2026-12-24". When a chore is due isn't stored: it
// follows from these fields and from when it was done, by the rules in
// web/src/due.ts and internal/due.
var Types = Set{
	// A list of chores, which people can share. Everything below is in its scope.
	{Name: "list", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
		{Name: "key", Kind: String, Max: 64}, // its id in the old app, if it's from there
	}},
	{Name: "chore", Fields: []Field{
		{Name: "name", Kind: String, Max: 200},
		{Name: "link", Kind: String, Max: 2000}, // a page that helps with it
		// "days" is so many days after it was last done, "on" is on certain days,
		// and "" is once.
		{Name: "repeat", Kind: String, Max: 10},
		{Name: "interval", Kind: Number}, // the days, for "days"
		// The days, for "on": "week 1 4" is Mondays and Thursdays, "month 31" the
		// last day of a month if it's shorter, and "year 12-24" Christmas Eve.
		{Name: "on", Kind: String, Max: 40},
		{Name: "date", Kind: String, Max: 10},      // when it's due for the first time, or "" for at once
		{Name: "createdOn", Kind: String, Max: 10}, // the day it was made
		{Name: "times", Kind: Number},              // how often to do it in all, or null for as long as it's there
		// Someone moved it to another day, "tomorrow" for example. That only
		// counts while the day it was last done is still movedFrom, which is "" for
		// never. So doing it ends the move, without a write that could get lost.
		{Name: "movedTo", Kind: String, Max: 10},
		{Name: "movedFrom", Kind: String, Max: 10},
		{Name: "key", Kind: String, Max: 64}, // its id in the old app, if it's from there
	}},
	// A chore was done on a day. Its id is made of the chore's and the day, so
	// that two people who tick the same thing mean the same.
	{Name: "done", Fields: []Field{
		{Name: "chore", Kind: Ref},
		{Name: "day", Kind: String, Max: 10},
		// The day it was due then, before anyone moved it. Doing Monday's chore on
		// Sunday counts for Monday.
		{Name: "due", Kind: String, Max: 10},
		{Name: "name", Kind: String, Max: 200}, // who did it, or "" if that's not known
	}},
}
