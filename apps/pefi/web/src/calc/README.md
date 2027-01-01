# The calculations

From what is stored to every number the app shows. No store, no DOM, no network and no clock: everything here runs in a Web Worker as well as on a screen.

## What a screen calls

All of it is exported by `plans/index.ts`.

```ts
import { household, givenOf, ratesOf, netWorth, startForecast } from "../calc/plans/index.ts";

const h = household(book, givenOf({ today, tax: answers, rates: ratesOf(book) }));
netWorth(h); // { total, assets, liabilities }
```

A screen doesn't make one: `useHousehold()` (`model/useHousehold.ts`) gives every screen the same Household of the open economy, made of the Book, today, the tax answers on the device and the Book's rates, and another one when any of them changes. `answer(() => budget(h))` gives `{ value }` or `{ error }` where a function may throw, and `plainOf(h)` what the Household was made of, for a forecast in the Web Worker.

A `Household` is a Book with what the numbers are worked out from that isn't in it. Every function takes one. It works out what several of them need (the stored rows in pefigo's order, the Baseline, the Transfer Schedule, the Balance History) once, the first time it is asked for, and keeps nothing else. **Make one for a Book and a day, and keep it as long as the Book is the same**: a Book is never changed, so a `WeakMap` from the Book does it. Nothing is kept outside a Household.

| | |
| --- | --- |
| `household(book: Book, given: Given): Household` | |
| `Given` | `{ today: Day; tax: TaxData; rates: Record<currency, number> }`. `today` is a `Day` (`day.ts`), never read from a clock here. `rates` is what one of a currency costs in the Default Currency. With `ways: PEFIGO` it counts as pefigo did (`ways.ts`); without, as pefi does. |
| `PlainGiven`, `givenOf(plain): AnsweredGiven` | The same as plain data, which can be posted: `tax` is the `TaxAnswers` the device has (`tax/answers.ts`). `given.tax.missing` lists what a calculation asked for that wasn't among them. |
| `ratesOf(book)`, `defaultCurrency(book)` | The stored exchange rates by currency, and the Default Currency (SEK when none is stored) |
| `forecastSettings(book): ForecastSettings`, `settingsError(settings)` | `{ samples, interval, startDays }`, each at its default when it isn't stored (10000, `*-01-01`, `*-*-*`), and why the Dashboard Forecast can't run with them |

Results are in pefi's terms: pefi's IDs, dates as `YYYY-MM-DD`, `null` for what isn't there. A function throws where pefigo's page fails, and says so below.

| Function | What it gives |
| --- | --- |
| `baseline(h): Baseline` | `{ events, leftOutEvents, leftOutAccounts }`: the planned Events at their dates, the unplanned ones, and the accounts left out with them |
| `forecastStart(h): string \| null` | The Forecast Start. `null` without a recorded balance. Throws for stored Forecast Start Days that aren't a date pattern. |
| `forecastError(h): string \| null` | Why the Baseline's forecast can't be loaded, such as a Gross Salary without tax data or a Bill Amount in a currency without a rate. While there is one, `transferCalculator` and `prepareForecast` throw. When it is the Transfer Schedule that fails, `transferTemplates`, `budget`, `dashboard` and `cashflows` throw too, and for a Bill Amount in a currency without a rate also `billAccounts`. Without one, none of the functions here throws for any of the 476 recorded households. |
| `accounts(h): AccountShown[]` | Every account by name: `{ id, name, inBaseline, startup, balance, balanceDate, growthId, annualRate, startingBalance }` |
| `netWorth(h): NetWorth` | `{ total, assets, liabilities }`, the Liabilities as a positive amount |
| `startupShares(h): StartupShown[]` | `{ accountId, sharesOwned, totalShares, avgPurchasePricePerShare, balance }` of every Startup Share account |
| `startupSharesHistory(h, accountId): Point[]` | What one was worth on each day a round or a share change is dated, up to the Forecast Start |
| `transferTemplates(h): TransferTemplates` | The Transfer Templates page: `rows` (single templates, groups of the same day and accounts as `group-<first member>`, and Bill accounts as `bill-account-<id>`, each with `amount` a month, `state` and `members`), `monthly`, `monthlyIncome`, `monthlyExpenses`, `leftOut` and `unavailable` |
| `salaries(h): SalaryShown[]` | `{ id, name, inBaseline, gross, currentAmount, end, segments, segmentsError, currentSegment }`. A segment has `start`, `end`, `netSalary`, `pensionContribution` and the `breakdown` of `salary.ts`. |
| `billAccounts(h): BillAccountShown[]` | Every Bill account with its Bills: `{ id, name, inBaseline, currentPeriod, monthly, yearly, end, chargeError }` |
| `dashboard(h): Dashboard` | `{ netWorth, budget, accountTypeGroups, balanceHistoryChart, hasSpecialDates }`. `accountTypeGroups(h)` and `balanceHistoryChart(h)` give two of them alone, and don't fail with the budget. |
| `balanceHistory(h): BalanceHistory` | `{ byAccountType, total }`: points of `{ date, balance }`, with Uncategorized under `""` |
| `budget(h): Budget` | `{ categories, grandTotal }`, each category with its `items` |
| `transferCalculator(h, day?: Day, entered?: Record<templateId, number>): Calculator` | `{ day, charged, needsAmount, ready, incomplete, moves }` for a day, today without one |
| `cashflows(h, "account" \| "accountType"): Cashflows` | `{ nodes, links }` for the flow chart, and `leftOut`: the Transfer Templates that say they aren't in it |
| `dashboardForecast(h): DashboardForecast` | What the overview's forecast chart starts from: `series` with their Balance History, and `marklines` |
| `dashboardForecastParams(h): ForecastParams \| undefined` | The Dashboard Forecast's parameters, from the Forecast Settings. `undefined` without a Special Date. Throws for settings it can't run with. |

### What pefigo's pages don't have

The screens show more than pefigo's pages did. These are worked out here too, from the same placings and schedules, so that no screen adds, divides or compares for itself. pefigo has nothing to hold them against: `web/test` has them with numbers worked out by hand.

| Function | What it gives |
| --- | --- |
| `payday(h, day?, entered?): Payday` | A day's transfers in the order they are charged, each with its `kind` (`fixed`, `percent` or `typed`), what is `expected` and what was `entered`, what the day does to every account (`accounts`), and the `moves`. It is the Transfer Calculator's day with **one difference**: an amount that nobody typed counts as what is expected, where `transferCalculator` has no moves until one is entered. The moves of both are whole numbers (`movesHaveFractions` below). |
| `startSkipped(h, day): string \| undefined` | Where a forecast starts with the balances that Payday records on a day, if the Forecast Start Days skip what comes right after it |
| `chargedDay(h, from, step?): Day \| undefined` | The nearest day after `from`, or before it, on which something is charged |
| `salaries(h)` | A segment also says `taxedBy`: the Tax Table and its year (`TaxedBy` and `taxTableFor` in `tax.ts`), and whether it is another year's because Skatteverket has none for its own |
| `billAccounts(h)`, `billTotals(h)` | A Bill says whether it is `counted`: in the Baseline, enabled, and of an enabled Bill account. An account's `monthly` and `yearly` add up the counted ones, and `billTotals` adds up the accounts. A Bill account that has Bills by the year and doesn't pay once a month (`oncePerMonth`) says so in `yearlyOff`: the numbers are pefigo's, and the Bills' screens warn. |
| `budget(h)` | An item also says what it is made `from` (the Transfer Template, with its Salary or Bill, or the account of an interest), and a category its `share` of the total |
| `accounts(h)` | `byRound` says that a Startup Share account's value is its rounds', not a recorded balance. `worthOf(balances)` is the Net Worth of any list of balances. |
| `startupValued(h, accountId)`, `afterRound(round)` | A Startup Share account's value today in steps, from the price of a share to what is left after the discount and the tax. And what follows from one round: the valuation and the shares after it, and the price of one. |
| `leaving(links)` | What leaves every node of the cashflows |
| `recorded.ts` | The recorded balances of an account by day, for the check-in, the table and an account's page: `recordedOn`, `asOf`, `before`, what a day's balances come to (`heldOn`, `dayTotal`), how one differs from the one before (`changeOf`, `markAgainst`), and an account's line (`accountHistory`, `accountSpark`) |
| `growths.ts` | A growth model with its days placed (`placedGrowth`), and a stored rate as a number (`rateOf`) |

Measured on a made-up household of the owner's size (25 accounts, 1,713 balances, 55 Transfer Templates, 2 Salaries, 26 Bills, 7 Events; `web/test/calc-cases-speed.test.ts`): each takes 0.5 to 3 ms from a new Household, and all of them on one Household 11 ms, where the tests run.

### A forecast

```ts
// In a Web Worker. A job is plain data.
const { setup, run, missing } = startForecast({ book, given: plainGiven, params });
post(setup);
while (!run.done) if (run.step()) post(run.result());
```

| | |
| --- | --- |
| `startForecast(job: ForecastJob): StartedForecast` | `job` is `{ book, given: PlainGiven, params?: ForecastParams }`. It gives `{ setup, run, missing }`. Throws where pefigo fails before a forecast runs: an interval that isn't a date pattern, or a forecast that can't be loaded. |
| `ForecastParams` | All optional: `duration` (days, 365) or `through` (a last day), `interval` (`*-*-28`), `groupBy` (`"none"`, `"type"`, `"total"`; `"type"`), `quantiles` (`bounds(0.8)`; `[]` for only means), `events` (other dates for Events by ID, `null` to leave one out), `mode` (`"paths"`, or `"redraw"` as pefigo ran), `samples` (2000), `seed` (0) |
| `ForecastSetup` | What the chart shows before any point: `{ start, max, series, marklines }`. A series has `{ id, name, color, accountIds, history }`: an account's ID, an Account Type's (`""` for Uncategorized) or `TOTAL`. `start` is `null` when there is nothing to forecast. |
| `run: ForecastRun` | `engine/run.ts`. `run.step()` works for a moment and answers whether the result changed; `run.result()` has `days` and, for every series in the setup's order, `mean` and one list for each quantile asked for. In `"paths"` mode a whole forecast is there after the first 256 futures, and every further 256 make it steadier. |
| `missing` | The questions to Skatteverket's data that the device had no answer to (`TaxQuestion`) |
| `prepareForecast(h, params): Prepared`, `runOf(prepared, settings?)` | The two halves of `startForecast`, for where there is a Household already |
| `bounds(share)` | The two quantiles around the middle share of outcomes, as pefigo works them out: `bounds(0.8)` is `[0.09999999999999998, 0.9]` |

## How it is put together

| | |
| --- | --- |
| `day.ts`, `pattern.ts`, `amount.ts`, `uncertain.ts`, `gonum.ts`, … | The building blocks: days, date patterns, stored amounts, values that aren't one number, Go's arithmetic |
| `salary.ts`, `tax.ts`, `leave.ts`, `pension.ts`, `isk.ts`, `growth.ts`, `shares.ts`, `currency.ts` | One rule each, on plain numbers |
| `engine/` | Runs a forecast on a `ForecastInput` |
| `plans/` | pefigo's `internal/model`: from a Book to what the pages show, and to a `ForecastInput` |

In `plans/`, in the order the work flows:

| | |
| --- | --- |
| `stored.ts` | The Book's rows as pefigo's queries list them: each list in the query's order, ties included |
| `place.ts`, `placed.ts` | Places the entries of Events (`placeEntries`): the Baseline, every Event at its own date, or other dates. And the types of what that gives. |
| `household.ts` | A Book and a Given, and the placings and schedules that are worked out once |
| `salaries.ts`, `bills.ts` | A Salary's segments and a Bill's amounts, and the Transfer Templates they make |
| `template.ts`, `schedule.ts` | The Transfer Schedule: its order, what is charged on a day, what a template moves in a month |
| `startups.ts` | Startup Share accounts: what they hold and are worth on a day |
| `forecast.ts` | `loadForecast`: the accounts and the schedule of a forecast, and the engine's input |
| `accounts.ts`, `history.ts`, `budget.ts`, `dashboard.ts`, `calculator.ts`, `suggested.ts`, `cashflows.ts`, `templates.ts`, `baseline.ts` | One page's numbers each |
| `recorded.ts`, `growths.ts` | The recorded balances and the growth models as the screens list them |
| `chart.ts`, `worker.ts` | A forecast's chart and its run |

## The proof

`testdata/reference/cases` has 476 made-up households with everything pefigo answered for them. `web/test/calc-cases.test.ts` works out the whole of `expect` for each from its Book, and compares: everything outside the forecasts must be the same number to the last bit, and every forecast point within 1e-12 of its size, both following futures and redrawing. It fails on a part of `expect` it doesn't know and on a missing case, and prints what it compared. `calc-cases-uncertain.test.ts` does the forecasts of the households with uncertain values, which the cases can't record: with pefigo's own random numbers, to the last digit.

All 476 match, with nothing set aside. Two of them have Transfer Templates that are alike in everything pefigo sorts them by, down to the second they were created in. pefigo then lists them in the order it stored them, which an import keeps in the field `order`.

## What pefigo does that one wouldn't guess

A difference from pefigo is a bug here or a decision for the owner. The owner has decided eight of them: each is a switch in `ways.ts`, named after what pefigo does. The app counts pefi's way (`PEFI`), and a Given with `ways: PEFIGO` counts as pefigo did, which is what the tests against the reference ask for.

Changed, with pefigo's way first:

- A transfer into an account that is already above its upper limit turns negative, so that what is over the limit flows back to where the transfer comes from. pefi counts another way (`overLimitFlowsBack` in `ways.ts`): what is missing up to the limit is never less than nothing, so such a transfer moves 0. The engine gets the ways with its input (`ForecastInput.ways`), in a forecast and on Payday.
- The tax on an ISK counts the balance at the end of each quarter, and takes the tax-free amount off each of the four. pefi counts another way (`iskByQuarterEnd` in `ways.ts`), Skatteverket's: a fourth of what the account was worth at the start of each quarter and of the year's deposits, less the tax-free amount once (`isk.ts`). In a forecast's first year the quarters that began before the Forecast Start are the recorded balances as of those days (`quarterStarts` in `plans/forecast.ts`). What was paid in before it isn't known and isn't counted. As in pefigo, the tax leaves the account on 1 January, and every ISK has the whole tax-free amount.
- A month of full parental leave isn't taxed. pefi counts another way (`fullLeaveUntaxed` in `ways.ts`): the föräldrapenning is taxed by column 5 of the Tax Table that the Salary's other months of the year are taxed by, which is Skatteverket's column for benefits without jobbskatteavdrag. `TaxData.table` takes the column, and a table that a device kept with column 1 only is missing its column 5 like a table that isn't there (`tax/answers.ts`).
- A tax rate that ends in ,50 has the Tax Table above it: 31,50 has table 32. pefi counts another way (`halfRateRoundsUp` in `ways.ts`): the table below, as Skatteverket says ("32:50 = tabell 32", "32:51 = tabell 33") and as Parplan does, with the rule they share (`tableNumberOf` in `platform/swe/skatteverket.ts`).
- The budget counts every recurring Transfer Template in full, also one that is charged once a year. pefi counts another way (`budgetCountsEveryCharge` in `ways.ts`): its charge times the days its recurrence matches in the twelve months that start with this month (`chargesInYear` in `plans/charges.ts`), a twelfth of it. An item that isn't charged twelve times says so in `share`. Which templates are in the budget is as in pefigo: those that apply today.
- The cashflows leave out every Transfer Template with "Matkort" in its name, a Salary's and a Bill's too. pefi counts another way (`cashflowsSkipMatkort` in `ways.ts`): a stored Transfer Template says itself that it is left out (`noCashflow`), which the import turns on for those names, and `cashflows` lists them as `leftOut`.
- A recorded balance is what the account held before its day's transfers, and a forecast starts on the day of the latest one. pefi counts another way (`balanceBeforeTransfers` in `ways.ts`): it is what the account held after them, as its owner records it, so a forecast starts the day after, from the balances, rounds and share changes up to the day before its start (`heldUpTo`). `payday` and `transferCalculator` likewise count from what was held before the day. For the tax on an ISK, a balance recorded on the first day of a quarter still counts as what it held when the quarter began.
- What to move between two accounts on a day is the exact sum, with its fractions. pefi counts another way (`movesHaveFractions` in `ways.ts`): the sum rounded to the nearest whole number, a half away from zero, and no move if that is 0. Only the moves are rounded. The transfers, what they do to each account and the forecast stay exact.

Carried over as it is:

- A gross Salary's net pay, a Bill by the year or in another currency, and a transfer capped by an upper limit are "mapped" values. Their mean is 100 samples drawn with seed 42 and added up: 0.1 comes out as 0.09999999999999981.
- An exchange rate of 0 means the amount isn't converted.
- A Bill Amount in a currency without a rate fails the whole Transfer Schedule, and so the budget, the dashboard, the Transfer Calculator and the cashflows. For a Bill of an unplanned Event it only makes that Bill "unavailable".
- A gross Salary without tax data for its year or the year before fails the same way. Tables of years after this one aren't asked for: this year's is used.
- A Transfer Template with an amount type other than `fixed` and `percent` is never charged, and fails nothing.
- The Forecast Start follows the latest balance of any account, also one of an unplanned Event and one dated after today. A Startup Share account's balances don't count.
- A share change with a Cash Account makes every placing need the Forecast Start, so Forecast Start Days that aren't a date pattern then fail every page.
- A Bill Amount by the year is charged as a twelfth on every recurrence of its Bill account, whatever that is: on a Bill account that pays every third month, a year comes to a third of the yearly amount. The rule is kept, and the Bills' screens warn (`yearlyOff`).
- A recurrence on the 31st skips the months without one. The day `last` is pefi's own, for the last day of every month (`*-*-last`): pefigo takes no such pattern.
- On the Transfer Templates page a group's row has no amount type and a fixed amount of 0.
- The dashboard's Account Type groups leave out the accounts without an Account Type, and the dashboard fails when the budget does.
- The budget counts a Startup Share account without a recorded balance as empty, and has a category that isn't there anymore under the ID `""`.
- The Transfer Calculator works out moves only once an amount is entered, and on a day without an amount to enter it never does. A transfer into an account with an upper limit makes it "incomplete".
- In the cashflows, two accounts of one name are one node.
- The Balance History's chart has at most 24 bars: its days are thinned out to periods of 1, 2, 3, 4 or 6 months and then whole years, the shortest that leaves no more.
- A forecast's default bounds are `(1 - 0.8) / 2` and `(1 + 0.8) / 2`: the first is a hair under a tenth.
- Redrawing, pefigo's way of running a forecast, draws every sample again at every step. Where a step isn't linear (an upper limit, an ISK's tax, the daily power of an uncertain yearly rate), its means aren't those of following each future, which is what `"paths"` does.

Decided here, where pefigo's data can't say:

- An amount that is stored as empty text counts as 0.
- A balance of an account that isn't there anymore is ignored.
- An account can have several share changes on one day, which pefigo refused. They apply in the order they were made (`createdAt`), then by ID (`compareChanges` in `place.ts`). pefigo orders the few that Events can bring to one day by ID alone.
- Transfer Templates that tie in pefigo's order and were made here, where nothing says which was stored first, are listed by ID, after those that came from pefigo.
