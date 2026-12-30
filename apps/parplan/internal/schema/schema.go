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
// Dates are text such as "2026-12-24", the same day in every time zone. Parents
// go by number, 0 or 1, as every plan has exactly two.
var Types = Set{
	// A family's plan, which people share. Everything below is in its scope.
	// web/src/plan/model.ts reads and writes it.
	{Name: "plan", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
		// Days are counted from here, on top of the state* fields of the
		// children. Leave before it is only a record. "" counts everything.
		{Name: "stateDate", Kind: String, Max: 10},
		// The plan is settled until and including this day, so the days that are
		// left are suggested after it. "" suggests them after the last leave.
		{Name: "fixedUntil", Kind: String, Max: 10},
	}},
	// One of the two parents. Its id is made of the plan's and the number, so
	// that nobody makes a third. They needn't be users.
	{Name: "parent", Fields: []Field{
		{Name: "parent", Kind: Number},
		{Name: "name", Kind: String, Max: 100},
		{Name: "salary", Kind: Number}, // kronor per month, before tax
		{Name: "kommun", Kind: String, Max: 100},
		{Name: "forsamling", Kind: String, Max: 100},
		{Name: "churchTax", Kind: Bool},
	}},
	{Name: "child", Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
		{Name: "birthDate", Kind: String, Max: 10},
		{Name: "births", Kind: Number}, // 2 for twins, who share their days
		{Name: "preschoolDate", Kind: String, Max: 10},
		// Days that each parent took before what's in the plan.
		{Name: "usedSjuk0", Kind: Number},
		{Name: "usedLagsta0", Kind: Number},
		{Name: "usedSjuk1", Kind: Number},
		{Name: "usedLagsta1", Kind: Number},
		// All days that each parent took before the plan's stateDate. They
		// replace the used* fields when there is such a date.
		{Name: "stateSjuk0", Kind: Number},
		{Name: "stateLagsta0", Kind: Number},
		{Name: "stateSjuk1", Kind: Number},
		{Name: "stateLagsta1", Kind: Number},
		{Name: "stateDouble", Kind: Number}, // of them, days that both took at once
		{Name: "stateSince4", Kind: Number}, // of them, days since the fourth birthday
		{Name: "createdAt", Kind: Number},
	}},
	// What an employer pays on top during leave.
	{Name: "topup", Fields: []Field{
		{Name: "parent", Kind: Number},
		{Name: "child", Kind: Ref},
		{Name: "pct", Kind: Number},
		{Name: "months", Kind: Number},
		// Months with top-up before the month of the plan's stateDate. Null
		// counts them from the leave in the plan.
		{Name: "stateMonths", Kind: Number},
		{Name: "createdAt", Kind: Number},
	}},
	// A period in which a parent takes so many days a week for a child.
	{Name: "rule", Fields: []Field{
		{Name: "parent", Kind: Number},
		{Name: "child", Kind: Ref},
		{Name: "start", Kind: String, Max: 10},
		{Name: "end", Kind: String, Max: 10},
		{Name: "daysPerWeek", Kind: Number},
		// What the parent does on the other weekdays: "work", "home", or "" for
		// at home until the child starts preschool.
		{Name: "rest", Kind: String, Max: 10},
		{Name: "createdAt", Kind: Number},
	}},
	// How many of the remaining days to take in a year.
	{Name: "yearGoal", Fields: []Field{
		{Name: "child", Kind: Ref},
		{Name: "year", Kind: Number},
		{Name: "days", Kind: Number},
		{Name: "createdAt", Kind: Number},
	}},
	// What someone painted on a day of a parent's calendar. Its id is made of
	// the plan's, the date and the parent, so that two people can paint at the
	// same time, and only the same day of the same parent is one thing.
	{Name: "day", Fields: []Field{
		{Name: "date", Kind: String, Max: 10},
		{Name: "parent", Kind: Number},
		{Name: "vacation", Kind: Bool},
		{Name: "leave", Kind: String, Max: 64}, // "" to go by the rules, "off", or the id of a child
		{Name: "rest", Kind: String, Max: 10},  // "" to go by the rules, "work" or "home", on a weekday without leave
	}},
}
