// The forecasts of the 18 households with uncertain values. A case has none
// recorded, since they come out differently every time. So they are proven in
// three steps:
//
// 1. With pefigo's own random numbers, the way pefigo runs gives pefigo's
//    numbers to the last digit, from what is stored: the means, the bounds
//    and the totals of all 34 forecasts that run.
// 2. What doesn't vary in them is the same number when each future is followed.
// 3. What varies has the same means both ways, where every step is linear.
//
// 14 of the 34 are in testdata/reference/engine/uncertain.jsonl, number by
// number. The input of the other 20 has a function in it (an uncertain gross
// salary's net pay, say), which can't be written down. What came out can:
// uncertain-digests.json, next to it, has a digest of every number of those,
// and the last day's as they are. The reference's TestDumpUncertainEngine
// (testdata/reference/engine/recorder) writes both files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dateOf } from "../src/calc/day.ts";
import { GoRand } from "../src/calc/engine/gorand.ts";
import { runForecast } from "../src/calc/engine/run.ts";
import type { AccountInput, ForecastInput, ForecastResult, SeriesInput } from "../src/calc/engine/types.ts";
import { forecastError, household, prepareForecast } from "../src/calc/plans/index.ts";
import { type Case, bookOf, casesOf, givenOf, withOldIds } from "./calc-cases-read.ts";
import { readDump } from "./calc-engine-dump.ts";

// What pefigo's recorder asks for (RefForecasts): 60 days by the day, and 1,000 by the month.
const FORECASTS = { daily: { duration: 60, interval: "*-*-*" }, monthly: { duration: 1000, interval: "*-*-01" } } as const;
type Which = keyof typeof FORECASTS;
const SHARES = [0.1, 0.9];
const FIXED = 1e-12;

interface Digested {
  case: string;
  forecast: Which;
  days: number;
  lastDay: string;
  numbers: number;
  digest: string;
  last: { id: string; mean: number; lower: number; upper: number }[];
}

const dumped = readDump(new URL("../../testdata/reference/engine/uncertain.jsonl", import.meta.url));
const digested: { samples: number; seed: number; forecasts: Digested[] } = JSON.parse(readFileSync(new URL("../../testdata/reference/engine/uncertain-digests.json", import.meta.url), "utf8"));
const cases = [...casesOf("uncertain.jsonl")];

/** What the engine runs for a forecast of a case, by account, and the series pefigo's dump has: every account and their total. */
function inputOf(c: Case, duration: number, interval: string): { input: ForecastInput; series: SeriesInput[] } {
  const book = bookOf(c);
  const input = prepareForecast(household(book, givenOf(c, book)), { duration, interval, groupBy: "none" }).input;
  const ids = input.accounts.map((a) => a.id);
  return { input, series: [...ids.map((id) => ({ id, accountIds: [id] })), { id: "total", accountIds: ids }] };
}

/** As pefigo ran it for the dump: redrawing, with Go's random numbers, the accounts taking their turns in order. */
function asPefigo(input: ForecastInput, series: SeriesInput[], samples: number, seed: number): ForecastResult {
  return runForecast(input, { mode: "redraw", samples, seed, series, quantiles: SHARES }, { literal: true, random: () => new GoRand(seed) });
}

const caseOf = (name: string): Case => {
  const c = cases.find((c) => c.name === name);
  assert.ok(c, name);
  return c;
};

test("pefigo's own random numbers give its forecasts of the uncertain households to the last digit, from what is stored", (t) => {
  let numbers = 0;
  const households = new Set<string>();
  for (const d of dumped) {
    const where = `${d.case}, ${d.forecast}`;
    const { input, series } = inputOf(caseOf(d.case), d.input.end - d.input.start, d.input.interval);
    const result = asPefigo(input, series, d.samples, d.seed);
    assert.deepEqual(result.days.map(dateOf), d.expect.days, where);
    assert.deepEqual(withOldIds(series.map((s) => s.id)), d.expect.accounts.map((a) => a.id), where);
    d.expect.accounts.forEach((account, i) => {
      const got = result.series[i]!;
      const columns: [string, readonly number[], Float64Array][] = [
        ["mean", account.balances, got.mean],
        ["lower", account.lower!, got.quantiles[0]!],
        ["upper", account.upper!, got.quantiles[1]!],
      ];
      for (const [name, want, have] of columns) {
        want.forEach((w, j) => assert.ok(Object.is(have[j], w), `${where}: ${name} of ${account.id} on ${d.expect.days[j]}: ${have[j]}, want ${w}`));
        numbers += want.length;
      }
    });
    households.add(d.case);
  }
  assert.equal(numbers, 7533);
  let digests = 0;
  for (const d of digested.forecasts) {
    const where = `${d.case}, ${d.forecast}`;
    const { input, series } = inputOf(caseOf(d.case), FORECASTS[d.forecast].duration, FORECASTS[d.forecast].interval);
    const result = asPefigo(input, series, digested.samples, digested.seed);
    assert.equal(result.days.length, d.days, where);
    assert.equal(dateOf(result.days.at(-1)!), d.lastDay, where);
    assert.deepEqual(withOldIds(series.map((s) => s.id)), d.last.map((s) => s.id), where);
    // The last day's numbers first: they say where a difference is, which a digest doesn't.
    d.last.forEach((want, i) => {
      const got = result.series[i]!;
      const have = { id: want.id, mean: got.mean.at(-1), lower: got.quantiles[0]!.at(-1), upper: got.quantiles[1]!.at(-1) };
      assert.deepEqual(have, want, where);
    });
    const all: number[] = [];
    for (const s of result.series) all.push(...s.mean, ...s.quantiles[0]!, ...s.quantiles[1]!);
    assert.equal(all.length, d.numbers, where);
    assert.equal(createHash("sha256").update(new Uint8Array(new Float64Array(all).buffer)).digest("hex"), d.digest, where);
    digests += all.length;
    households.add(d.case);
  }
  assert.equal(digests, 12276);
  // Every uncertain household is in one of the two, but the one whose forecast can't be loaded.
  const without = cases.filter((c) => !households.has(c.name));
  assert.deepEqual(
    without.map((c) => c.name),
    ["uncertain/1012"],
  );
  for (const c of without) {
    const book = bookOf(c);
    assert.notEqual(forecastError(household(book, givenOf(c, book))), null, c.name);
  }
  t.diagnostic(`uncertain forecasts as pefigo ran them: ${dumped.length + digested.forecasts.length} forecasts of ${households.size} households, ${numbers} numbers one by one and ${digests} by digest`);
});

/** The households that have a forecast, each with its forecast by the month cut to 400 days: enough for every kind of step, and quick. */
const STATISTICS = { duration: 400, interval: "*-*-01" };
const forecastable = cases.filter((c) => c.name !== "uncertain/1012");
const seeds = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

/** Every series' mean on every reported day, one run after the other. */
function means(input: ForecastInput, series: SeriesInput[], mode: "paths" | "redraw", samples: number, from: number, count: number): Float64Array[][] {
  return seeds(from, count).map((seed) => runForecast(input, { mode, samples, seed, series }).series.map((s) => s.mean));
}

const close = (a: number, b: number) => Object.is(a, b) || Math.abs(a - b) <= FIXED * Math.max(Math.abs(a), Math.abs(b));

test("what doesn't vary in an uncertain household's forecast is the same number when each future is followed", (t) => {
  let fixed = 0;
  let all = 0;
  for (const c of forecastable) {
    const { input, series } = inputOf(c, STATISTICS.duration, STATISTICS.interval);
    // Redrawn as pefigo does, with three seeds: a series doesn't vary when its mean and both its bounds are one number, the same in
    // all three. The mean alone doesn't say it: of a balance that is never touched, pefigo answers the mean the distribution has.
    const redrawn = [7, 8, 9].map((seed) => asPefigo(input, series, 50, seed).series);
    const followed = runForecast(input, { mode: "paths", samples: 64, seed: 1, series, quantiles: SHARES });
    series.forEach((s, i) => {
      all++;
      const first = redrawn[0]![i]!.mean;
      if (!redrawn.every((run) => [run[i]!.mean, ...run[i]!.quantiles].every((column) => column.every((n, j) => Object.is(n, first[j]))))) return;
      fixed++;
      const got = followed.series[i]!;
      // Within 1e-12 of its size, the recorder's own bound for a fixed point: its last digits depend on how many samples are added up.
      first.forEach((want, j) => {
        for (const have of [got.mean[j]!, got.quantiles[0]![j]!, got.quantiles[1]![j]!]) assert.ok(close(have, want), `${c.name}: ${s.id} on ${dateOf(followed.days[j]!)}: ${have}, want ${want}`);
      });
    });
  }
  // Some of every kind, so that neither half of the proof is empty.
  assert.ok(fixed >= 10 && all - fixed >= 30, `${fixed} of ${all} series don't vary`);
  t.diagnostic(`uncertain forecasts, what doesn't vary: ${fixed} of ${all} series of ${forecastable.length} households`);
});

const uncertain = (value: { kind: string } | undefined): boolean => value !== undefined && value.kind !== "fixed";

/**
 * Whether an account has a step that isn't linear in what is uncertain. Then
 * the mean of redrawing, where every operation draws its samples again, need
 * not be the mean of the futures (see calc-engine-statistics.test.ts): a
 * limit, an ISK's tax, the daily power of an uncertain yearly rate, and a
 * Startup Share account with anything uncertain.
 */
function notLinear(a: AccountInput): boolean {
  if (a.upperLimit !== undefined || a.tax !== undefined) return true;
  if (a.growth === undefined) return false;
  if (a.growth.kind === "models") return a.growth.models.some((m) => m.kind === "fixed" && uncertain(m.annualRate));
  const g = a.growth;
  const values = [g.totalShares, g.ownedShares, g.valuation, g.taxRate, g.discountFactor, g.purchasePricePerShare, ...g.rounds.flatMap((r) => [r.preMoneyValuation, r.preMoneyShares, r.investment]), ...g.shareChanges.flatMap((c) => [c.deltaShares, c.totalPrice]), ...g.options.flatMap((o) => [o.strikePricePerShare, o.numShares])];
  return values.some(uncertain);
}

/** The accounts whose means must agree: all but those with a step that isn't linear, and those that money moves between them and such an account. */
function linear(input: ForecastInput): Set<string> {
  const links = new Map<string, Set<string>>(input.accounts.map((a) => [a.id, new Set<string>()]));
  const link = (a: string | undefined, b: string | undefined) => {
    if (a === undefined || b === undefined || a === "" || b === "" || !links.has(a) || !links.has(b)) return;
    links.get(a)!.add(b);
    links.get(b)!.add(a);
  };
  for (const t of input.transfers) link(t.fromAccountId, t.toAccountId);
  for (const a of input.accounts) {
    link(a.id, a.cashFlow?.destinationId);
    if (a.growth?.kind !== "startup") continue;
    for (const c of a.growth.shareChanges) link(a.id, c.cashAccountId);
    for (const o of a.growth.options) link(a.id, o.sourceAccountId);
  }
  const out = new Set<string>();
  const leave = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    for (const other of links.get(id)!) leave(other);
  };
  for (const a of input.accounts) if (notLinear(a)) leave(a.id);
  return new Set(input.accounts.map((a) => a.id).filter((id) => !out.has(id)));
}

test("following each future gives the means that pefigo's way of redrawing has, where every step is linear", (t) => {
  const RUNS = 12;
  let compared = 0;
  let left = 0;
  let worst = 0;
  for (const c of forecastable) {
    const { input, series } = inputOf(c, STATISTICS.duration, STATISTICS.interval);
    const agree = linear(input);
    // The total too, when every account is in it.
    const checked = series.map((s) => s.accountIds.every((id) => agree.has(id)));
    // 12 runs each way, with seeds of their own: 128 futures, and 64 samples redrawn.
    const followed = means(input, series, "paths", 128, 1000, RUNS);
    const redrawn = means(input, series, "redraw", 64, 2000, RUNS);
    const days = followed[0]![0]!.length;
    series.forEach((s, i) => {
      if (!checked[i]) return void left++;
      // In the middle and on the last day.
      for (const j of [Math.floor(days / 2), days - 1]) {
        const stats = (runs: Float64Array[][]) => {
          const mean = runs.reduce((sum, run) => sum + run[i]![j]!, 0) / RUNS;
          return { mean, error: runs.reduce((sum, run) => sum + (run[i]![j]! - mean) ** 2, 0) / (RUNS - 1) / RUNS };
        };
        const a = stats(followed);
        const b = stats(redrawn);
        compared++;
        // What doesn't vary either way is the same number, as above.
        if (close(a.mean, b.mean)) continue;
        // Welch's t: the difference of the two averages over its standard error, measured from how the runs of each way differ among themselves.
        const distance = Math.abs(a.mean - b.mean) / Math.sqrt(a.error + b.error);
        worst = Math.max(worst, distance);
        // About 22 degrees of freedom or fewer: beyond 5 once in 20,000 numbers when the two ways agree.
        assert.ok(distance < 5, `${c.name}: the mean of ${s.id} on day ${j}: ${a.mean} following, ${b.mean} redrawing, ${distance.toFixed(1)} standard errors apart`);
      }
    });
  }
  // Enough of the households' series are linear for the comparison to say something.
  assert.ok(compared >= 40, `${compared} means compared`);
  t.diagnostic(`uncertain forecasts, both ways: ${compared} means of ${forecastable.length} households compared, the worst ${worst.toFixed(1)} standard errors apart, ${left} series left out for a step that isn't linear`);
});
