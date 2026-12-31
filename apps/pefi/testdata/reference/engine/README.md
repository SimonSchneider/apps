# Forecasts as pefigo's engine ran them

What pefigo's `loadForecast` hands to `finance.RunForecast`, and what came out, for forecasts of the made-up households in `../cases`. The engine in `web/src/calc/engine` is replayed on them by `web/test/calc-engine-reference.test.ts`. `web/test/calc-engine-dump.ts` reads them. `web/test/calc-cases-uncertain.test.ts` works the uncertain ones out again from what is stored.

| File | Forecasts | |
| --- | --- | --- |
| `fixed.jsonl` | 100 | Without uncertain values: 100 samples, as recorded in `../cases`. Every point is the one in the case's `expect.forecasts`. |
| `uncertain.jsonl` | 14 | With uncertain values: 50 samples, seed 7, the accounts taking their turns in the order given. For every account and for their total: the mean, and the bounds of the middle 80 %. |
| `uncertain-digests.json` | 20 | The same, of the forecasts whose input can't be written down. Only what came out, as a digest. |

One forecast to a line:

| Field | |
| --- | --- |
| `case`, `forecast` | The case in `../cases`, and which of its forecasts: `daily`, `monthly` or `placed` |
| `samples`, `seed` | What `uncertain.NewConfig` got. Without a seed it was 0. |
| `input` | `start`, `end` (the day after the last), `interval`, `accounts` and `transfers`, with the names of `web/src/calc/engine/types.ts` |
| `expect.days` | The reported days |
| `expect.accounts[]` | `id` and `balances`, the mean on every day. In `uncertain.jsonl` also `lower` and `upper`, the quantiles 0.1 and 0.9, and a last one with the ID `total`: the accounts added up in order, as a forecast in total does. |

A value is `{"text": …}`, as pefigo stores it, or `{"constant": …}` for a mapped value that gives the same number in every sample, such as a gross Salary's net pay. An ISK's `isk` lists the parameters `ParamsFunc` gave, by the day they change on. A priority is written as text.

`uncertain-digests.json` has `samples`, `seed` and `forecasts`, one to a line:

| Field | |
| --- | --- |
| `case`, `forecast` | As above |
| `days`, `lastDay` | How many days were reported, and the last of them |
| `numbers`, `digest` | How many numbers came out, and the SHA-256 of all of them, each as its 8 bytes, the lowest first: every account in the order they took their turns and then their total, and for each its means, its lower and its upper bounds, each for every day |
| `last` | The last day's numbers as they are: `id`, `mean`, `lower` and `upper` of every account and of `total`. They say where a difference is, which a digest doesn't. |

## How they were made

From the patched pefigo of `../recorder` (run `record.sh` up to where it has made its copy), with three more changes, all in `recorder/` here:

- `finance.patch` adds two things to `pkg/finance`. `OnRun` is called with what a forecast is run with. `InOrder` makes the accounts take their turns in the order given, where pefigo ranges over a map: when growth, interest and tax are applied, and when a balance is sampled for the transfers of a priority. Without `InOrder` nothing changes, and pefigo's own tests pass.
- `engine_dump_test.go` and `engine_uncertain_dump_test.go` go into `internal/model`.

```
PEFI_REFERENCE_CASES=<../cases> PEFI_ENGINE_DUMP=<file> TZ=UTC go test ./internal/model -run 'TestDumpEngine$'
PEFI_REFERENCE_CASES=<../cases> PEFI_ENGINE_DUMP=<file> PEFI_ENGINE_DIGESTS=<file> TZ=UTC go test ./internal/model -run 'TestDumpUncertainEngine$'
```

The first writes all 426 forecasts that run the engine (1.8 MB). `fixed.jsonl` is a part of them, picked by `recorder/select.py`: from pefigo's tests the monthly and placed forecasts with a transfer or more than a plain balance, every eighth made-up household by the month, and one large household by the day. The other 648 forecasts of the cases have no Forecast Start or fail, and never reach the engine.

The second writes `uncertain.jsonl` and `uncertain-digests.json` as they are. Of the 18 uncertain households, one has a forecast that can't be loaded, and the other 17 have 34 forecasts. 14 of them, of 7 households, can be dumped. The other 20 have a mapped value of uncertain parts, such as an uncertain gross Salary's net pay, which is a function and has no text: they are digested. Each forecast is run again after the dump with a new `uncertain.NewConfig(7, 50)`, a new ISK tax model, which keeps what it saw of the year, and a copy of each Startup Share account's model made before the first run, which changes the shares it owns.
