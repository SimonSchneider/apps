# Pefi

What's special about this app. The top of the repository says how to work on every app, and docs/framework.md what they're built on.

Pefi replaced pefigo, an older app. It was first made to give pefigo's numbers exactly, and its owner compared the two on his own data before anything was changed. Since then **pefi counts differently only where its owner decided so, one switch for each** (`web/src/calc/ways.ts`): the app counts with `PEFI`, and the tests against the reference with `PEFIGO`, which must keep matching every recorded number. Any other difference from pefigo is a bug here, or a decision for the owner, and never something to fix quietly. To change one more of pefigo's ways, add a switch as `ways.ts` says, and prove the new way with numbers worked out by hand.

## How it's put together

- Everything belongs to an `economy`, which is also what is shared. Nearly everyone has one. Which one is open is kept per device (`web/src/ui/chosen.ts`).
- It works without an account.
- `web/src/model` reads the data: `book.ts` is everything in one economy, as the calculations and the screens want it. Screens get it with `useBook()`.
- `web/src/calc` has the calculations, without UI, and its README lists them. Every number on a screen comes from `calc/plans`, worked out from a `Household`: a Book with today, the device's tax answers and the exchange rates. Screens get it with `useHousehold()`, and never work out a number of their own.
- `web/src/ui/fields` is what every form is made of: a field saves by itself when it's left, writes only what changed, and shows its error next to itself. It has two indexes: `index.ts` for the screens, and `plain.ts` for what has no UI (how an amount or a recurrence is said, colors, date patterns), which is all that a file without JSX and a test import. `ui/edit.ts` deletes a thing with what depends on it, with one Undo. `web/src/ui/charts` draws.
- The five places (Overview, Balances, Money, Future, More) are one file each in `web/src/screens`, and `Screen` in `ui/widgets.tsx` puts the bar or the rail around them. What belongs to a place is in a folder next to it: `overview`, `balances` and `accounts`, `money` (one folder each for transfers, salaries, bills, budget, cashflows and payday), `future` (events, forecast, dates) and `settings`.
- Payday has the transfers first and then the check-in (`CheckInDay` of `balances`), as that is how its owner does it. What it records is what the accounts hold after the transfers, and the forecast starts the day after. The accounts that money is spent from get a suggested balance (`calc/plans/suggested.ts`), which is only recorded when its owner says so.
- A bill shows the icon of the website in its link. Pefi's own server gets it from the website (`server/icons.ts`), and never from a service that collects icons, which would learn whose bills are from where. It's asked for the website's name only, never the whole link. `web/src/icons` keeps the icons on the device. Without an account or an icon, the bill's first letter shows.
- A sheet that closes returns to the screen that it was opened over, by `goBack`. Back leads up instead, which docs/framework.md has ("Back"). `ui/above.ts` says what is above an entry.
- AI assistants get their numbers from `calc/plans` too (`server/tools.ts`), and read Skatteverket's tables with the same `TaxTables`. They can only write balances.
- A forecast is worked out on the device, in a Web Worker (`web/src/worker.ts`). `web/src/forecast` starts it, shares one run between the screens that ask for the same forecast, and keeps finished ones on the device. A screen asks with `useForecast()`.
- `ui/base.css` has what every screen is built from: use its steps and classes before adding new ones. A place's own rules are in a file next to its screens, and `style.css` only lists them, in the order they apply.
- One thing is said one way everywhere: a recurrence with `recurrenceSaid`, an amount with `amount` and the economy's currency (`useCurrency()`), a date with `shortDate`. Things are added with "Add a …", in a sheet called "New …", and deleted with "Delete".
- The comment at the top of `web/src/schema.ts` says how dates, offsets, amounts and patterns are written.

## The words

One word for one thing, on every screen.

| Word | What it is | Type |
| --- | --- | --- |
| Snapshot, shown as a balance | What an account held on a day, after that day's transfers | `balance` |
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
| Forecast, Forecast Start | The projection of every balance, and its first day: after the latest Snapshot of any account | |

## Ids

`web/src/model/ids.ts` has the rules, which can't change once real data is in: an id is forever, and two devices have to make the same one.

- A `balance` has `b<day>-<account>`, so that there is one per account and day.
- A `rate` has `<economy>_<currency>`.
- Everything else has a random id.
- What came from pefigo has `<economy>-<pefigo's id>`, where the first part is the economy's id in 22 characters. Nothing is made that way anymore, and nothing reads an id for it. Where entries are the same in everything else, the order of their ids decides, so these keep deciding as they did in pefigo.
- A `transfer` that came from pefigo has an `order`: its place among those that pefigo stored in the same moment, which is how transfers that are equal in everything else are listed. Don't copy it when a transfer is duplicated.
- An economy isn't made with the store's `createRoot`, but with `createEconomy` (`model/economy.ts`): the edit that makes it has the lowest stamp there is, so that it reaches the server before anything that is in it.

## The file

Under More, "Save as a file" saves everything in an economy, and "Open a saved file" makes a new economy of one, on the start screen and under Economies. `model/file.ts` has both, and `screens/settings/File.tsx` the buttons.

- **Files that people saved must stay openable.** The file is the economy's entities as they are stored: `{ entities: [{ id, type, scope, fields }] }`, like the server's backup, which opens the same way. So a new field is in the file by itself, and a field never changes what it means.
- Opening never changes an economy that is here. Everything in the file gets a new id, so the same file can be opened twice, and next to the economy it was saved from.
- The new ids are given in the order of the old ones, so that what the order of ids decides stays decided the same way. A balance and a rate get the id that follows from their new account and economy.
- What doesn't fit is left out, not refused: a type or a field that isn't known, a value of the wrong kind, what refers to something that isn't in the file.
- The file is a copy of everything. `web/test/file.test.ts` holds it to that: an economy made as the screens make one (`web/test/file-made.ts`) comes back field by field. When a screen writes something else for a new thing, or a type gets a field, change `file-made.ts` with it.
- The app once imported pefigo's exports, and saved files in pefigo's format. It does neither anymore. `importedAt` is the time of the export that something came from, and nothing reads it.

## The reference

`testdata/reference` holds what pefigo answered for made-up data: 476 cases of an export of pefigo and the numbers that pefigo worked out from it. Its README says how it was recorded. The tests named `calc-*` hold the calculations against it, counting pefigo's way. Don't edit it by hand. The tests named `ways-*` prove what pefi counts differently.

Only the tests read pefigo's exports: `web/test/pefigo.ts` turns one into entities, and says where every column goes. The browser tests start from the same made-up households, as the file that Pefi saves of them (`openFile` in `e2e/helpers.ts`).

## Privacy

Finances are personal. No saved file, balance or name of a real account goes into a test, a screenshot or a commit. Tests build their households in code (`web/test/made.ts`).
