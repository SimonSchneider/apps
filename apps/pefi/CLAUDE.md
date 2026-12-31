# Pefi

What's special about this app. The top of the repository says how to work on every app, and docs/framework.md what they're built on.

Pefi replaces pefigo, an older app. It was first made to give pefigo's numbers exactly, and its owner compared the two on his own data before anything was changed. Since then **pefi counts differently only where its owner decided so, one switch for each** (`web/src/calc/ways.ts`): the app counts with `PEFI`, and the tests against the reference with `PEFIGO`, which must keep matching every recorded number. Any other difference from pefigo is a bug here, or a decision for the owner, and never something to fix quietly. To change one more of pefigo's ways, add a switch as `ways.ts` says, and prove the new way with numbers worked out by hand.

## How it's put together

- Everything belongs to an `economy`, which is also what is shared. Nearly everyone has one. Which one is open is kept per device (`web/src/ui/chosen.ts`).
- It works without an account.
- `web/src/model` reads the data: `book.ts` is everything in one economy, as the calculations and the screens want it. Screens get it with `useBook()`.
- `web/src/calc` has the calculations, without UI, and its README lists them. Every number on a screen comes from `calc/plans`, worked out from a `Household`: a Book with today, the device's tax answers and the exchange rates. Screens get it with `useHousehold()`, and never work out a number of their own.
- `web/src/ui/fields` is what every form is made of: a field saves by itself when it's left, writes only what changed, and shows its error next to itself. It has two indexes: `index.ts` for the screens, and `plain.ts` for what has no UI (how an amount or a recurrence is said, colors, date patterns), which is all that a file without JSX and a test import. `ui/edit.ts` deletes a thing with what depends on it, with one Undo. `web/src/ui/charts` draws.
- The five places (Overview, Balances, Money, Future, More) are one file each in `web/src/screens`, and `Screen` in `ui/widgets.tsx` puts the bar or the rail around them. What belongs to a place is in a folder next to it: `overview`, `balances` and `accounts`, `money` (one folder each for transfers, salaries, bills, budget, cashflows and payday), `future` (events, forecast, dates) and `settings`.
- Back leads to where a screen was opened from, and to the place above it only when the app was opened there (`goBack`). A sheet that closes and a page whose thing is deleted go the same way.
- A forecast is worked out on the device, in a Web Worker (`web/src/worker.ts`). `web/src/forecast` starts it, shares one run between the screens that ask for the same forecast, and keeps finished ones on the device. A screen asks with `useForecast()`.
- `ui/base.css` has what every screen is built from: use its steps and classes before adding new ones. A place's own rules are in a file next to its screens, and `style.css` only lists them, in the order they apply.
- One thing is said one way everywhere: a recurrence with `recurrenceSaid`, an amount with `amount` and the economy's currency (`useCurrency()`), a date with `shortDate`. Things are added with "Add a …", in a sheet called "New …", and deleted with "Delete".
- The types in `internal/schema` follow pefigo's tables one to one. Its comment at the top says how dates, offsets, amounts and patterns are written.

## The words

They are pefigo's, and the app says them as pefigo did.

| Word | What it is | Type |
| --- | --- | --- |
| Snapshot, shown as a balance | What an account held at the start of a day, before that day's transfers | `balance` |
| Account Type | Groups accounts. Without one, an account is Uncategorized. | `accountType` |
| Startup Share Account | An account of shares in a startup. It has no balances: its value follows from investment rounds and Share Changes. | `account` with `startup` |
| Transfer Template | Money that moves on a recurrence. Without `from` it is income, without `to` an expense. | `transfer` |
| Salary, Salary Amount | Income on a recurrence, and what it pays from a day on. A Gross Salary is before tax. | `salary`, `salaryAmount` |
| Bill account, Bill, Bill Amount | Bills that leave one account on the same days | `billAccount`, `bill`, `billAmount` |
| End | A day from which a transfer, a salary or a bill no longer applies. The earliest one counts. An End Date is the first day something no longer applies. | `transferEnd`, `salaryEnd`, `billEnd` |
| Event | A group of entries around one date, such as buying an apartment. An entry in an Event has no dates: each is a number of days after the Event's, in the field ending in `Offset`. | `event` |
| Baseline | The plans as they are stored: everything outside an Event, and the planned Events | |
| Special Date | A day to see in the charts. The last one ends the forecast on the overview. | `specialDate` |
| Net Worth, Assets, Liabilities | The sum of every account's current balance, and its positive and its other part | |
| Forecast, Forecast Start | The projection of every balance, and its first day: on or after the latest Snapshot of any account | |

## Ids

`web/src/model/ids.ts` has the rules, which can't change once real data is in: an id is forever, and two devices have to make the same one.

- What came from pefigo has `<economy>-<pefigo's id>`, where the first part is the economy's id in 22 characters. pefigo breaks ties between entries of the same day by their ids, and the old id at the end keeps that order.
- A `balance` has `b<day>-<account>`, so that there is one per account and day.
- A `rate` has `<economy>_<currency>`.
- Everything else has a random id.
- A `transfer` from pefigo has an `order`: its place among those that pefigo stored in the same moment, which is how pefigo lists transfers that are equal in everything else. Don't copy it when a transfer is duplicated.
- An economy isn't made with the store's `createRoot`, but with `createEconomy` (`model/economy.ts`): the edit that makes it has the lowest stamp there is, so that it reaches the server before imported entries, whose stamps are in the past.

## The import

`model/pefigo.ts` turns an export of pefigo into entities and back, and says where every column goes. `model/import.ts` writes them, and `screens/Import.tsx` asks first and shows the check afterwards.

- **Files that people exported must stay importable.** Both pefigo's own export and the file of `tools/export-pefigo.py`, at schema 0034 or later.
- Every imported value has the time of the export as its stamp (`model/stamps.ts`), and the last write of a field wins. So a newer export replaces what an older one said, and leaves alone what was changed here after it was made. What an earlier export brought and a newer one no longer has is deleted, unless it was changed here since.
- The same file gives the same edits on every device, to the stamp. Importing twice, or on two devices, changes nothing.
- `importedAt` is the time of the export that something last came from. Without it, it was made here.
- What pefigo has no column for and an import takes to be so (`assumed`: a transfer with Matkort in its name is left out of Cashflows) is an edit of its own with the earliest stamp there is after the economy's (`assumedStamp`). So it is written only where nobody has written the field here, and a later export never brings it back.
- `toPefigo` writes an economy back as an export. `web/test/roundtrip.test.ts` sends every reference export through both. A new column of pefigo needs a home in `tables`, or a reason there.
- `model/export.ts` is the file that More saves: `toPefigo` at that moment, with what pefigo has no place for under `pefi` (the economy that wrote it, the exchange rates, which transfers are left out of Cashflows, and where a 0 stands for a number that was never typed). What was made here is `pefi-<its id in 22 characters>` in it. These files must stay importable too. Imported into the economy that wrote it, one says nothing about pefigo: what was made here keeps its id, nothing is marked as imported, and nothing is deleted for not being in it.
- The file is a copy of everything. `web/test/export-every.test.ts` holds it to that: an economy made as the screens make one (`web/test/export-made.ts`) comes back field by field. When a screen writes something else for a new thing, or a type gets a field, change `export-made.ts` with it.

## The reference

`testdata/reference` holds what pefigo answers for made-up data: 476 cases of an export and the numbers that pefigo works out from it. Its README says how it was recorded. The tests named `calc-*` hold the calculations against it, counting pefigo's way. Don't edit it by hand. The tests named `ways-*` prove what pefi counts differently.

## Privacy

Finances are personal. No export, balance or name of a real account goes into a test, a screenshot or a commit. Tests build their exports in code (`web/test/made.ts`).
