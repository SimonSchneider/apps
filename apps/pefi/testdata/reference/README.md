# The pefi reference

pefi works out its numbers in TypeScript. pefigo, the app it replaces, works them out in Go. This directory holds what pefigo answers, so that pefi can be tested against it: this stored data in, these numbers out.

Everything here is made up. No real person's data is in it. The one real thing is Skatteverket's tax table 31 for 2025, which is public.

All of it was written by a program, from pefigo's own code at commit `dba9ec1520646ba56c932e9c414397eca4a5a96b`. Don't edit the files by hand. To make them again, see [Recording again](#recording-again).

## What's here

| | |
| --- | --- |
| `cases/` | The cases, one JSON object per line |
| `vectors/` | Small inputs and answers for one building block each, one JSON file per block |
| `refdata/` | Data that many cases share: tax table 31 of 2025 |
| `summary.json` | What the last recording made: how many tests ran, how many cases each file has, which tests gave none and why |
| `recorder/` | The program that made all this, and `record.sh`, which runs it |

`summary.json` has the exact counts. This is the recording it describes:

| File | Cases | From |
| --- | --- | --- |
| `cases/tests-1.jsonl`, `tests-2.jsonl` | 272 + 108 | pefigo's own tests |
| `cases/generated-1.jsonl`, `generated-2.jsonl` | 73 + 5 | 78 made-up households without uncertain values. The last 6 are large. |
| `cases/uncertain.jsonl` | 18 | 18 made-up households with uncertain values |

A file ends where the next case would make it larger than 1.9 MB, which is why two of them are in two parts. Read every `*.jsonl` file in `cases/`.

## A case

```json
{"name": "…", "also": ["…"], "today": "2026-12-31", "uncertain": true, "export": {…}, "given": {…}, "expect": {…}}
```

| Field | |
| --- | --- |
| `name` | For a case from a test, the test's name as Go gives it: `TestName` or `TestName/subtest`. `generated/<seed>` and `uncertain/<seed>` for the households. |
| `also` | The other tests that had the same data, the same today and the same `given`. They are one case. Left out when there are none. |
| `today` | The day the numbers were worked out on. pefigo asks the clock for it in many places, so it is part of the input. |
| `uncertain` | `true` when the data has a value that isn't fixed, or a lognormal growth model with a volatility. Left out otherwise. See [Uncertain cases](#uncertain-cases). |
| `export` | The stored data, exactly as pefigo's export (`Service.ExportData`) gives it |
| `given` | Everything else the numbers depend on |
| `expect` | What pefigo answers |

Dates are `YYYY-MM-DD`. Numbers are written in full, never rounded. JSON has no NaN or infinity, so those would be written as the texts `"NaN"`, `"Infinity"` and `"-Infinity"`. No case has one, but some vectors do.

### `export`

```json
{"schema_version": "0034_share_change_cash_account.sql", "exported_at": "…", "tables": {"account": [{…}, …], …}}
```

There are 25 tables, each a list of rows as the database holds them, with the column names as keys. This is the file pefi's import reads. `exported_at` is the fixed clock's time, not a real one.

### `given`

| Field | |
| --- | --- |
| `tax.table_numbers` | What pefigo was answered when it asked which tax table a kommun and församling have: `kommun`, `forsamling`, `year`, `church_member`, and `number` or `error`. In the order pefigo first asked. |
| `tax.tables` | What it was answered when it asked for a tax table: `number`, `year`, and one of `rows`, `ref` and `error`. A row is `[from, to, percent, tax]`: the tax a month on an income from `from` up to and including `to`. With `percent` 1, `tax` is a percentage of the whole income. `to` is 0 in the last row. `ref` names a file in this directory that has the rows instead, such as `refdata/tax_table_31_2025.json`. |
| `rates` | What it was answered when it asked for an exchange rate: `from`, `to`, and `rate` or `error`. `rate` is how much of `to` one of `from` is. |
| `forecasts` | The forecasts that were run, by name. See below. |
| `transfer_amounts` | The amounts entered in the Transfer Calculator for `expect.transfer_calculator_entered`, by Transfer Template ID. Left out when today needs none. |
| `transfer_days` | The other days the Transfer Calculator was asked about, for `expect.transfer_calculator_days`: `day`, and `amounts` as above. Left out when there are none. |

A question that isn't in `tax` or `rates` was never asked. pefigo asks nothing else of the outside world.

A year in `tax` is the one pefigo asked about. For a part of a gross Salary it asks about the year the part starts in, but no later than today's year. When that has no answer, it asks about the year before, and then gives up.

Each of `forecasts` has:

| Field | |
| --- | --- |
| `duration_days` | How many days the forecast runs, from the Forecast Start |
| `interval` | The date pattern of the days it reports |
| `samples` | How many samples it ran with: 100 |
| `group_by` | Always `none`: one line per account |
| `placements` | By Event ID, where an Event was placed: `{"date": "…"}`, or `{"left_out": true}`. Events that aren't listed are as the Baseline has them. |

There are three:

| Name | |
| --- | --- |
| `daily` | 60 days, every day (`*-*-*`) |
| `monthly` | 1000 days, the first of every month (`*-*-01`) |
| `placed` | 500 days, the 15th of every month (`*-*-15`), with placements. Only in a case with Events. Counting the Events by ID: the first is 45 days later than its date, the second is left out, the third is 20 days earlier, the fourth is placed on its own date, which plans it if it wasn't, and so on from the fifth. |

### `expect`

Some data makes pefigo fail, and that is part of what's recorded. Any part of `expect` that pefigo could not work out is `{"error": "…"}` instead, with pefigo's message. A test should check that pefi fails there too, not that the words are the same.

| Field | |
| --- | --- |
| `forecast_start` | The day the forecast starts from, or null when there is none |
| `forecast_error` | Why the Baseline's forecast can't be set up. Left out when it can. |
| `baseline` | Which Events and accounts the Baseline has |
| `accounts` | Every account: its balance now, its growth and its Starting Balance |
| `net_worth` | `total`, `assets`, `liabilities` |
| `startup_shares` | Every Startup Share account |
| `schedule` | The Transfer Schedule on today |
| `salaries` | Every Salary |
| `bills` | Every Bill account and its Bills |
| `dashboard` | What the dashboard shows |
| `balance_history` | The Balance History |
| `budget` | The Budget |
| `transfer_calculator` | The Transfer Calculator for today, with nothing entered |
| `transfer_calculator_entered` | The same with `given.transfer_amounts` entered. Only when today needs an amount. |
| `transfer_calculator_days` | The same for each of `given.transfer_days`, in that order |
| `cashflows` | The Cashflows chart, `by_account` and `by_account_type` |
| `forecasts` | The points of each forecast in `given.forecasts`, by name. Left out in an uncertain case. |

**`baseline`**

| Field | |
| --- | --- |
| `events` | The Events the Baseline places: `id`, `name`, `date`. By date, name and ID. |
| `left_out_events` | The unplanned Events, which it leaves out |
| `left_out_accounts` | The IDs of the accounts it leaves out, because they belong to an unplanned Event. Sorted. |

Why a Transfer Template, Salary or Bill is left out is in `schedule.left_out`, `salaries[].in_baseline` and `bills[].bills[].in_baseline`.

**`accounts[]`**, in pefigo's order

| Field | |
| --- | --- |
| `id`, `name` | |
| `in_baseline` | false for an account of an unplanned Event |
| `current_balance`, `current_balance_date` | The mean of the latest snapshot and its date. For a Startup Share account without snapshots, what its shares are worth today. null without either. |
| `growth_model_id`, `annual_rate` | The growth model that applies today and the mean of its rate. null without one. |
| `starting_balance` | The mean of the balance on the Forecast Start. null when there's no forecast, or for an account the Baseline leaves out. |

**`startup_shares[]`**

| Field | |
| --- | --- |
| `account_id` | |
| `shares_owned`, `total_shares`, `avg_purchase_price_per_share` | As the account's page shows them today |
| `balance` | What the owned shares are worth today, or null |
| `history` | `date` and `balance` on each day a round or share change is dated: what the forecast's chart shows before its first point. With a Forecast Start it stops before that day and ends with the balance on it. null when the forecast can't be set up. |

**`schedule`**

| Field | |
| --- | --- |
| `rows` | The rows of the Transfer Templates page, in its order. A row is a Transfer Template (see below) with `amount`, what it moves when it is charged as of today, and `state`: `Active`, `Inactive` or `Disabled`. A row that stands for a group, such as a Bill account, has `members`, which are rows too, and an empty `amount_type`. |
| `monthly` | `id` and `amount` of the active recurring Transfer Templates: one month of transfers as of today |
| `monthly_income`, `monthly_expenses` | The sums the page shows |
| `left_out` | The Transfer Templates the Baseline leaves out, with `reason`: `event` when the template's own Event is unplanned, `account` when it moves money from or to an account of an unplanned Event |
| `unavailable` | Salaries and Bills of unplanned Events that can't be worked out: `name`, `event_id`, `source`, `reason` |

A Transfer Template has `id`, `name`, `from_account_id`, `to_account_id`, `amount_type` (`fixed` or `percent`), `amount_fixed` (its mean), `amount_percent`, `priority`, `recurrence`, `start_date`, `end_date`, `enabled`, `budget_category_id`, `event_id` and `source`. `source` is null for one that was saved as a Transfer Template. For one that pefigo makes from a Salary or a Bill it has `type` (`salary` or `bill`), `entity_id`, `label`, `bill_account_id` and `bill_account_name`. The ID of such a template starts with `salary:` or `bill:`.

**`salaries[]`**

| Field | |
| --- | --- |
| `id`, `name`, `is_gross` | |
| `in_baseline` | false for a Salary of an unplanned Event |
| `current_amount` | What it pays today |
| `end` | The day it ends, or null |
| `segments` | For a gross Salary, its parts in order. null for a net one. |
| `segments_error` | Why the parts can't be worked out, such as a year without tax data. Left out otherwise. |
| `current_segment` | Which of `segments` applies today, counted from 0, or null |

A segment has `start_date`, `end_date`, `net_salary` (its mean), `pension_contribution` (its mean, or null) and `breakdown`: `gross_monthly`, `vacation_supplement`, `sick_pay_deduction`, `vab_deduction`, `partial_parental_deduction`, `adjusted_gross`, `tax`, `net_monthly`, `is_full_parental_leave`, `fk_sjuk_compensation` and `pension_contribution`.

**`bills[]`**: `id`, `name` and `bills`. Each Bill has `id`, `name`, `in_baseline`, `current_period` (`monthly` or `yearly`), `monthly` and `yearly` in the Default Currency, and `charge_error` when what a Bill of an unplanned Event would charge can't be worked out.

**`dashboard`**

| Field | |
| --- | --- |
| `net_worth` | `total`, `assets`, `liabilities` |
| `account_type_groups` | For each Account Type that has accounts: `account_type_id`, `total_balance`, `account_ids`. Accounts without a type are in no group. |
| `account_chart` | For each group: `name`, `color`, and `accounts` with `name` and `balance` |
| `balance_history_chart` | `dates`, and `series` with `name`, `color` and `data`, one number per date |
| `has_special_dates` | |

**`balance_history`**: `by_account_type`, a list of `date` and `balance` for each Account Type ID, with the accounts without a type under `""`, and `total`, the same for all of them.

**`budget`**: `grand_total`, and `categories` with `category_id`, `name`, `color`, `total`, `chart_value` and `items`. An item has `name`, `amount`, `source` and `chart_value`. `chart_value` is the amount as the chart shows it, rounded to two decimals.

**`transfer_calculator`** and the two like it

| Field | |
| --- | --- |
| `day` | |
| `charged` | `id` and `amount` of the Transfer Templates charged that day whose amount is known, in the order they are charged |
| `needs_amount` | The same for those whose amount has to be entered, with what was entered, or 0 |
| `ready` | Whether an amount was entered. pefigo only works out transfers then. |
| `incomplete` | Whether a transfer was left out because its amount wasn't one number |
| `transfers` | What to move: `from_account_id`, `to_account_id`, `amount`. Left out in an uncertain case. |

The amounts entered are the mean of each template's own amount. The other days are chosen from the 45 days after today: the two on which the most Transfer Templates are charged, days that need an amount first, and of equal days the earlier. A case has fewer than two when fewer days have a charge. pefigo's page asks about today unless another day is chosen. The other days are here because today seldom has anything to move: 19 of them have transfers, all in generated households.

**`cashflows.by_account`** and **`by_account_type`**: `nodes` with `name`, `label` and `color`, and `links` with `source`, `target`, `value` and `label`.

**`forecasts.<name>`**

| Field | |
| --- | --- |
| `max` | Where the chart ends: the day after the forecast's last day |
| `days` | The days it reports, in order |
| `accounts` | `id` and `balances`, the mean balance of the account on each of `days` |

## How it's made the same every time

pefigo was changed in one way only: where it reads the clock, it reads one that can be fixed. Nothing was fixed, moved or tidied. `recorder/pefigo.patch` is the whole change, and [What the recorder changes in pefigo](#what-the-recorder-changes-in-pefigo) lists it.

- **The clock** is fixed with the environment variable `PEFI_REFERENCE_TODAY=YYYY-MM-DD`. It starts at noon UTC that day. Where pefigo stores a time, such as when a row was made, the clock moves on by a millisecond, so that rows still come in the order they were saved. Where pefigo only reads the time, it doesn't move.
- **Time zone:** everything ran with `TZ=UTC`.
- **IDs** come from a fixed series of numbers, not from chance.
- **One test at a time** (`-parallel 1`), so that every test gets the same times and IDs.
- **No network.** A test's fake Skatteverket and rate server answer as the test set them up, and those answers are in `given`. Where pefigo would have asked the real ones, it is answered with an error instead. The address of a test's rate server, which changes from run to run, is written `http://rates.test` in an error.
- **Forecasts** are only recorded for data without uncertain values. Each was run twice, with 100 and with 137 samples, and the recording fails unless every point agrees to within 1e-12 of its size. They need not agree exactly: see [Things pefigo does that the port should know](#things-pefigo-does-that-the-port-should-know).

pefigo leaves the order of a few lists to chance. They are sorted here, so compare them the same way:

| List | Order here |
| --- | --- |
| `budget.categories` | Largest total first. pefigo does that too, but equal totals come in any order: here by `category_id`. |
| `budget.categories[].items` | Largest amount first, then by name and source |
| `budget.grand_total` | pefigo adds the totals in any order, which can change the last digit. Here they are added in the order listed. |
| `dashboard.account_type_groups` and `account_chart` | Largest total first, then by Account Type ID |
| `cashflows.by_account_type.nodes` | The Account Types by name and color, then Income, then Expenses. pefigo leaves out a node that no link uses. |
| `baseline.left_out_accounts` | By ID |

### Uncertain cases

A case with `"uncertain": true` has no `forecasts` and no `transfers`, since they come out differently every time. Everything else is there, and every number is a mean as pefigo works it out: exact for a fixed value, the middle of a uniform one and the mean of a normal one.

## Where the cases come from

**pefigo's own tests.** Every place where a test of `internal/model` or `internal/controller` opens a database records the data the test leaves behind, when the test ends. 895 tests and subtests ran and passed. 505 left a database behind:

- 380 are cases.
- 69 had the same data, today and `given` as another, and are in its `also`.
- 55 left nothing behind but settings, and are dropped.
- 1 dropped a table to make a read fail (`TestAFailedDefaultCurrencyReadFailsTheBills`), so it has no export.

5 more could not be recorded. `summary.json` names the dropped tests and these, with the reason:

- `TestDashboardForecastStreamEndsWhenTheSetupCannotBeRefreshed` closes its database itself.
- `TestMigratingEndDatesToEndsKeepsTheDaysATransferTemplateTransfersOn` and `TestMigratingToExclusiveEndDatesKeepsChargingOnTheOldEndDate` run a migration that makes IDs with SQLite's `randomblob()`, so they differ in every run.
- `TestSalaryFormsPutASalaryAndItsPartsInAnEventInDaysAfterItsDate` and `TestTheDashboardAndTheAccountsPageShowTheSameNetWorth` save their data in the order of a Go map, so the IDs go to different rows in every run.

The tests of the `pkg` packages have no database. What they cover is in the vectors.

The tests ran on 2026-12-31. Most of them have dates around the real day they were written for, so much of their data is in the past here.

**Generated households.** `recorder/overlay/internal/model/reference_generate_test.go` makes households from a seed, through the same `Service` methods the app's forms use, so pefigo's own checks and defaults apply. They have every kind of entry: accounts with snapshots, growth models, upper limits and cash flows, ISK accounts, Transfer Templates with Ends, gross and net Salaries with amounts, adjustments, pension and parental leave, Bill accounts with Bills in other currencies and by the year, Startup Share accounts with rounds, share changes and options, Events, planned and not, and yearly parameters. Each has its own today, one of 12, among them 31 December, 1 January, 29 February and the last days of months. Their names, amounts and rates are made up. Gross Salaries are taxed by the real tax table 31 of 2025.

The uncertain households are made the same way, with some values that aren't fixed.

## The vectors

For the parts that are easier to port one function at a time. A file is:

```json
{"about": "…", "<section>": {"about": "…", "vectors": [ … ]}, …}
```

Each `about` says what the section's vectors are and which pefigo function gave them. A vector is an object, or a list where a section says so. There are 4885.

| File | Vectors | |
| --- | --- | --- |
| `dates.json` | 635 | Dates as days since 1970, and parsing them |
| `date_patterns.json` | 124 | Which days a pattern such as `*-*/3-25` matches, and which patterns are accepted |
| `durations.json` | 99 | Durations such as `1y2m3w4d`, and days after an Event |
| `amounts.json` | 278 | What an amount field takes, with arithmetic |
| `percent.json` | 437 | Percentages as typed and as stored |
| `human_numbers.json` | 67 | Numbers with `k` and `m`, and thousands separators |
| `currency.json` | 117 | The currencies, converting and showing amounts, reading the rate server's answer |
| `uncertain_values.json` | 407 | Stored values: reading, writing, means, arithmetic, quantiles |
| `tax_tables.json` | 1753 | The tax on an income by a tax table, reading Skatteverket's rows, the table number |
| `salary_adjustments.json` | 158 | Vacation supplement, sick leave, VAB |
| `parental_leave.json` | 192 | Partial and full parental leave |
| `itp1_pension.json` | 130 | The ITP1 pension |
| `salary_breakdown.json` | 124 | A whole gross salary, taxed by table 31 of 2025 |
| `isk_tax.json` | 7 | The tax on an ISK, day by day over years |
| `growth.json` | 218 | What a balance grows by in a day, and which growth model applies |
| `startup_share_state.json` | 119 | The shares owned and their average price, and a round's post-money numbers |
| `startup_shares.json` | 20 | Rounds, share changes and options, step by step |

## The plain entry point

pefigo works out most numbers in methods that read the database. `PlainExpect` in `recorder/overlay/internal/model/reference_source_plain.go` works out the whole of `expect` from `export`, `given` and `today` alone: no database, no network and no cache. It is the closest thing in Go to what pefi has to do.

The database path is the truth. Every case was recorded from the `Service` with its database. `TestPlainEntryPointReproducesEveryRecordedCase` then works out every case again with `PlainExpect` and requires the same bytes. It did for all 476. `record.sh` runs it every time.

What it is made of:

- **pefigo's own functions** for every calculation: the schedule, salaries and their parts, bills, the Baseline, the forecast, Startup Shares, net worth.
- **Written again** (`reference_source_plain.go`): what the `Service` methods do before they calculate. That is reading the rows in each query's order, putting them in pefigo's types, and answering the tax and rate questions from `given`. Each method names the `Service` method it stands for.
- **Copied word for word** (`reference_source_plain_copies.go`): the part after the reading in five methods that read and calculate in one function. They are the Budget, the Balance History, its chart, the Transfer Calculator and the Cashflows chart.

Two limits:

- It still sets the fixed clock to the case's today, because pefigo's functions read the clock in three places.
- It runs forecasts grouped by account only, as the cases are. Grouping by Account Type, the quantiles and the forecast cache are not covered. Neither are the pages and forms.

## Recording again

```sh
git clone https://github.com/SimonSchneider/pefigo /tmp/pefigo
git -C /tmp/pefigo checkout dba9ec1520646ba56c932e9c414397eca4a5a96b
apps/pefi/testdata/reference/recorder/record.sh /tmp/pefigo
```

It needs Go and git, and the network for Go modules that aren't downloaded yet. It takes about a minute. The clone is only read. With a second argument the reference is written there instead of here.

`record.sh` copies the clone, applies `pefigo.patch`, adds the files in `overlay/`, and does the same for goslu, the library pefigo gets its dates and IDs from (`goslu.patch`, `goslu-overlay/`). It runs all of pefigo's tests on the fixed clock, which records the cases and the vectors. It stops if a test fails. Then it writes `cases/`, `vectors/`, `refdata/` and `summary.json` again and runs the plain entry point's test.

Two runs give the same bytes. If one doesn't, something in pefigo depends on chance and isn't listed above.

The Go files under `recorder/` are sources for that copy of pefigo. They aren't part of this repository's build, which skips `testdata`.

### What the recorder changes in pefigo

`pefigo.patch` touches 31 files:

- `go.mod` uses the copy of goslu next to it.
- `time.Now()` is `clock.Now()` where the time is stored, and `clock.Read()` where it is only read: today's date, the seed of a forecast, how old a cached forecast is, the year, and `exported_at`. In six test files, `time.Now`, `time.Since` and `time.Sleep` are the clock's too.
- `GetRate` in `pkg/currency` is renamed `getRate`. The overlay has a `GetRate` that calls it and notes the answer.
- The seven places where tests open a database get one line that records the case when the test ends. Two tests get a line that says why they can't be recorded.

`goslu.patch` makes `date.Today()` and new IDs use the same clock. Without `PEFI_REFERENCE_TODAY` the clock is the real one and IDs are random, as before. pefigo's tests pass both ways.

Everything else is new files in `overlay/`: the recorder (`reference_*.go`), the generator, the vectors' tests, and `cmd/refpack`, which sorts the cases into files.

## Things pefigo does that the port should know

The cases and vectors show all of these. They are listed because they are easy to miss.

**Means**

- A gross Salary's net pay, a Bill by the year or in another currency, and a transfer capped by an upper limit are "mapped" values. Their mean is 100 samples added one by one and divided by 100, which is not always the number itself: 0.1 comes out as 0.09999999999999981. `vectors/uncertain_values.json` has examples.
- A forecast point is the mean of its samples, added in order and divided by how many there are. So its last digits depend on the number of samples. Compare forecast points to within 1e-12 of their size, not exactly. Everything outside `forecasts` can be compared exactly.

**The Transfer Calculator**

- It works out transfers only on a day with a Transfer Template whose amount has to be entered, and only once one is entered. An amount has to be entered when it isn't stored as one number: a gross Salary and its pension, a Bill by the year or in another currency, and an uncertain amount. On any other day `transfers` is empty, whatever is charged.
- It lists only transfers between two accounts, with opposite ones netted. Income and expenses are not in `transfers`.

**Salaries and tax**

- A gross Salary without tax data fails more than itself: the schedule, the forecast, the Budget, the dashboard, the calculator and the Cashflows are all errors for that household.
- The tax year is the year a part of the salary starts in, at most today's year, and then the year before. Only 2025 has a table here. So a part works when the earlier of its start year and today's year is 2025 or 2026.
- A month of full parental leave is not taxed: what Försäkringskassan pays is the net pay. pefi is meant to tax it, so `vectors/parental_leave.json` and the cases with full parental leave will differ there on purpose.

**Dates**

- A snapshot dated after today moves the Forecast Start past today.
- `*-*-31` skips months without a 31st. `Cron.Matches` panics on a pattern that isn't three parts. pefigo checks patterns when they are saved, and again before a forecast: a stored one that is wrong is a `forecast_error`.
- A month is 30 days and a year 365 in a duration.

**Startup Shares**

- Selling more shares than are owned gives a negative number of shares and a negative balance.
- The total price of a sale is not used after the Forecast Start.

**Typed values**

- `1_000` is read as 1000, as Go reads it. A number with `k` or `m` that is too large wraps around.
- `normal(x,0)` and `uniform(a,a)` are not accepted.
- Stored numbers are written in full, without an exponent.

**The dashboard**

- Its groups and the chart of accounts leave out accounts without an Account Type. Net worth and the Balance History count them.

**Defaults**

- A forecast has 10000 samples unless the settings say otherwise. The recorded ones use 100.
