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
// Workouts, exercises and so on go by the ids that they have in export files,
// which are older than this schema: "ex-squat", or a random UUID. The ids of
// entities are made from those, as internal/store/records.go says. key is the
// one from the file, or "" if it follows from the entity's id. Fields that name
// something else have such an id too, and it may be of something that's gone.
var Types = Set{
	// All that one person logs. It's never shared, and everyone has only one, as
	// its id is made of theirs. Everything below is in its scope.
	{Name: "log", Root: true, Fields: []Field{
		{Name: "createdAt", Kind: Number},
	}},
	{Name: "exercise", Fields: []Field{
		{Name: "key", Kind: String, Max: 2000},
		{Name: "name", Kind: String, Max: 2000},
	}},
	// A workout.
	{Name: "session", Fields: []Field{
		{Name: "key", Kind: String, Max: 2000},
		{Name: "startedAt", Kind: Number},
		{Name: "endedAt", Kind: Number}, // null while it's going on
		{Name: "routineId", Kind: String, Max: 2000},
		// The exercises of the routine that it was started from, as a JSON array
		// of ids. "" is a workout without a routine.
		{Name: "plan", Kind: String, Max: 100_000},
	}},
	{Name: "set", Fields: []Field{
		{Name: "key", Kind: String, Max: 2000},
		{Name: "sessionId", Kind: String, Max: 2000},
		{Name: "exerciseId", Kind: String, Max: 2000},
		{Name: "weight", Kind: Number}, // in kilos, 0 for bodyweight
		{Name: "reps", Kind: Number},
		{Name: "warmup", Kind: Bool},
		{Name: "at", Kind: Number},
	}},
	{Name: "routine", Fields: []Field{
		{Name: "key", Kind: String, Max: 2000},
		{Name: "name", Kind: String, Max: 2000},
		{Name: "exercises", Kind: String, Max: 100_000}, // a JSON array of ids
		{Name: "createdAt", Kind: Number},
	}},
}
