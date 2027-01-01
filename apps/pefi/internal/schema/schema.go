// Package schema declares every synced entity type.
//
// This is the only place a type is declared. The server validates writes
// against it, and `make generate` turns it into web/src/schema.gen.ts for the
// web app.
//
// The types follow the tables of pefigo, the app this one replaces, one to
// one, so that its exports can be imported and its numbers compared. What the
// words mean is in ../../CLAUDE.md.
//
// How values are written:
//
//   - A date is YYYY-MM-DD. A start without a date counts as 1970-01-01, which is
//     how pefigo wrote since always.
//   - An entry with an event has no dates of its own. Each of its dates is a
//     number of days after the Event's date, in the field next to it that ends
//     in Offset, and can be below zero. So moving an Event is one change.
//   - An amount is a number in the economy's currency. Where it may be
//     uncertain it is text: a number, uniform(min,max) or normal(mean,sd).
//   - A rate is a fraction: 0.05 is 5 %.
//   - A date pattern is year-month-day, each of them a number, * or */n:
//     *-*-25 is the 25th of every month. The day may also be last, the last
//     day of a month whichever it is, which pefigo doesn't have.
//   - createdAt is when it was made, in milliseconds. What came from pefigo
//     has what pefigo stored, which is in seconds for some tables. It only
//     says what comes first.
//   - importedAt is when the pefigo export was made that it came from.
//     Nothing is imported anymore, and nothing reads it.
package schema

// What types are made of: Set, Field, String and so on.
import . "github.com/simonschneider/apps/internal/platform/schema"

const (
	name    = 200
	amount  = 100 // text of an amount that may be uncertain
	date    = 10
	pattern = 40
	color   = 7
	word    = 20 // one of a few words, such as fixed or percent
)

// Types lists every synced type. Once people use the app, fields and types may
// be added freely, but never renamed, removed or given another kind: devices can
// hold old edits. docs/adding-data.md says how to choose them.
var Types = Set{
	// Someone's finances, which they can share as a whole. Everything else is
	// in its scope. The forecast settings are its fields.
	{Name: "economy", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "currency", Kind: String, Max: 3}, // the Default Currency, SEK if empty
		{Name: "forecastSamples", Kind: Number},
		{Name: "forecastInterval", Kind: String, Max: pattern},  // the days a forecast reports
		{Name: "forecastStartDays", Kind: String, Max: pattern}, // the days a forecast may start on
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	// An Account Type groups accounts, and a category groups what is in the budget.
	{Name: "accountType", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "color", Kind: String, Max: color},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "category", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "color", Kind: String, Max: color},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	{Name: "account", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "accountType", Kind: Ref},
		{Name: "category", Kind: Ref}, // puts its interest in the budget
		{Name: "isk", Kind: Bool},
		{Name: "upperLimit", Kind: Number},
		// Growth is paid out on these days, to payoutTo or else to the account itself.
		{Name: "payoutPattern", Kind: String, Max: pattern},
		{Name: "payoutTo", Kind: Ref},
		// A Startup Share account has no balances: its rounds and share changes say what it's worth.
		{Name: "startup", Kind: Bool},
		{Name: "taxRate", Kind: Number},
		{Name: "valuationDiscount", Kind: Number}, // the shares count at this fraction of their valuation
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// What an account held at the start of a day. Its id follows from the
	// account and the day, so there is at most one. See web/src/model/ids.ts.
	{Name: "balance", Fields: []Field{
		{Name: "account", Kind: Ref},
		{Name: "date", Kind: String, Max: date},
		{Name: "amount", Kind: String, Max: amount},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "growth", Fields: []Field{
		{Name: "account", Kind: Ref},
		{Name: "model", Kind: String, Max: word}, // fixed or lognormal
		{Name: "rate", Kind: String, Max: amount},
		{Name: "volatility", Kind: String, Max: amount},
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "end", Kind: String, Max: date}, // the first day it no longer applies, as every end here
		{Name: "endOffset", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	// A Transfer Template. Without from it is income, and without to an expense.
	{Name: "transfer", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "from", Kind: Ref},
		{Name: "to", Kind: Ref},
		{Name: "amountType", Kind: String, Max: word}, // fixed or percent
		{Name: "amount", Kind: String, Max: amount},
		{Name: "percent", Kind: Number}, // of what the from account holds
		{Name: "priority", Kind: Number},
		// A date pattern, or one date for a single transfer. In an Event, a single
		// transfer has no recurrence, and onceOffset says how many days after the Event it is.
		{Name: "recurrence", Kind: String, Max: pattern},
		{Name: "onceOffset", Kind: Number},
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "disabled", Kind: Bool},
		{Name: "noCashflow", Kind: Bool}, // left out of Cashflows, as pefigo left out what has Matkort in its name
		{Name: "category", Kind: Ref},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "order", Kind: Number}, // its place among those pefigo stored in the same moment, which it lists in that order
		{Name: "importedAt", Kind: Number},
	}},
	// A day from which a transfer, a salary or a bill no longer applies. It can
	// be in another Event than what it ends, and the earliest one counts.
	{Name: "transferEnd", Fields: []Field{
		{Name: "transfer", Kind: Ref},
		{Name: "date", Kind: String, Max: date},
		{Name: "offset", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	{Name: "salary", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "to", Kind: Ref},
		{Name: "pension", Kind: Ref}, // the account its pension contribution goes to
		{Name: "priority", Kind: Number},
		{Name: "recurrence", Kind: String, Max: pattern}, // as a transfer's
		{Name: "onceOffset", Kind: Number},
		{Name: "category", Kind: Ref},
		{Name: "disabled", Kind: Bool},
		// A gross salary's amounts are before tax, by the tax table of its kommun and församling.
		{Name: "gross", Kind: Bool},
		{Name: "kommun", Kind: String, Max: 100},
		{Name: "forsamling", Kind: String, Max: 100},
		{Name: "church", Kind: Bool},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "salaryAmount", Fields: []Field{
		{Name: "salary", Kind: Ref},
		{Name: "amount", Kind: String, Max: amount},
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// How much a gross salary is away from work in a year, from a day on.
	{Name: "salaryAdjustment", Fields: []Field{
		{Name: "salary", Kind: Ref},
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "vacationDays", Kind: Number},  // a year
		{Name: "sickDays", Kind: Number},      // each time
		{Name: "sickOccasions", Kind: Number}, // a year
		{Name: "vabDays", Kind: Number},       // a year
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// Parental leave while working, in days a year.
	{Name: "partialLeave", Fields: []Field{
		{Name: "salary", Kind: Ref},
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "end", Kind: String, Max: date},
		{Name: "endOffset", Kind: Number},
		{Name: "sjukDays", Kind: Number},    // at sjukpenningnivå
		{Name: "lagstaDays", Kind: Number},  // at lägstanivå
		{Name: "skippedDays", Kind: Number}, // work days without salary
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// Parental leave with no salary, with days a week at sjukpenningnivå.
	{Name: "fullLeave", Fields: []Field{
		{Name: "salary", Kind: Ref},
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "end", Kind: String, Max: date},
		{Name: "endOffset", Kind: Number},
		{Name: "sjukDaysPerWeek", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "salaryEnd", Fields: []Field{
		{Name: "salary", Kind: Ref},
		{Name: "date", Kind: String, Max: date},
		{Name: "offset", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	// Bills that are paid from one account on the same days.
	{Name: "billAccount", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "from", Kind: Ref},
		{Name: "recurrence", Kind: String, Max: pattern},
		{Name: "priority", Kind: Number},
		{Name: "disabled", Kind: Bool},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "bill", Fields: []Field{
		{Name: "billAccount", Kind: Ref},
		{Name: "name", Kind: String, Max: name},
		{Name: "category", Kind: Ref},
		{Name: "disabled", Kind: Bool},
		{Name: "notes", Kind: String, Max: 5000, Merge: Prose},
		{Name: "url", Kind: String, Max: 2000},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "billAmount", Fields: []Field{
		{Name: "bill", Kind: Ref},
		{Name: "amount", Kind: String, Max: amount},
		{Name: "period", Kind: String, Max: word}, // monthly or yearly
		{Name: "currency", Kind: String, Max: 3},  // the economy's if empty
		{Name: "start", Kind: String, Max: date},
		{Name: "startOffset", Kind: Number},
		{Name: "end", Kind: String, Max: date},
		{Name: "endOffset", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "billEnd", Fields: []Field{
		{Name: "bill", Kind: Ref},
		{Name: "date", Kind: String, Max: date},
		{Name: "offset", Kind: Number},
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	// An investment round of the company behind a Startup Share account.
	{Name: "round", Fields: []Field{
		{Name: "account", Kind: Ref},
		{Name: "date", Kind: String, Max: date},
		{Name: "offset", Kind: Number},
		{Name: "valuation", Kind: Number}, // of the whole company, before the investment
		{Name: "shares", Kind: Number},    // all of them, before the round
		{Name: "investment", Kind: Number},
		{Name: "event", Kind: Ref},
		// Of several rounds on one day, the one saved last counts.
		{Name: "savedAt", Kind: Number},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// Shares bought, or sold if below zero, and what was paid or received for all of them.
	{Name: "shareChange", Fields: []Field{
		{Name: "account", Kind: Ref},
		{Name: "date", Kind: String, Max: date},
		{Name: "offset", Kind: Number},
		{Name: "shares", Kind: Number},
		{Name: "price", Kind: Number},
		{Name: "cash", Kind: Ref}, // the account that pays or is paid, in a forecast
		{Name: "event", Kind: Ref},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	{Name: "option", Fields: []Field{
		{Name: "account", Kind: Ref},
		{Name: "source", Kind: Ref}, // the account that pays the strike price
		{Name: "shares", Kind: Number},
		{Name: "strike", Kind: Number}, // a share
		{Name: "granted", Kind: String, Max: date},
		{Name: "end", Kind: String, Max: date}, // the day it is exercised
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},

	// A group of entries around one date, such as buying an apartment. The
	// Baseline has the planned ones.
	{Name: "event", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "date", Kind: String, Max: date},
		{Name: "unplanned", Kind: Bool},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// A day to see in the charts. The last one ends the forecast on the overview.
	{Name: "specialDate", Fields: []Field{
		{Name: "name", Kind: String, Max: name},
		{Name: "date", Kind: String, Max: date},
		{Name: "color", Kind: String, Max: color},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
	// What one unit of another currency costs in the economy's. Its id follows
	// from the currency, so every device converts a bill the same way, offline too.
	{Name: "rate", Fields: []Field{
		{Name: "currency", Kind: String, Max: 3},
		{Name: "rate", Kind: Number},
		{Name: "date", Kind: String, Max: date}, // the day the rate is of
	}},
	// Sweden's amounts and rates of a year, from a day on.
	{Name: "yearlyParams", Fields: []Field{
		{Name: "start", Kind: String, Max: date},
		{Name: "inkomstbasbelopp", Kind: Number},
		{Name: "prisbasbelopp", Kind: Number},
		{Name: "schablonranta", Kind: Number}, // for the tax on an ISK
		{Name: "iskFribelopp", Kind: Number},
		{Name: "createdAt", Kind: Number},
		{Name: "importedAt", Kind: Number},
	}},
}
