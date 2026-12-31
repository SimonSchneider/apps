// Forecasts of uncertain values come out differently for every seed, so they are checked as statistics:
// against what the mathematics says where it says something, and one way of running against another
// where it doesn't. Every bound is a number of standard errors, said where it is used.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { GoRand } from "../src/calc/engine/gorand.ts";
import { type RunSettings, runForecast } from "../src/calc/engine/run.ts";
import type { ForecastInput, ForecastOptions, ForecastResult } from "../src/calc/engine/types.ts";
import * as u from "../src/calc/uncertain.ts";
import { ZOO_FIXED, zoo } from "./calc-engine-helpers.ts";

const START = dayOf("2027-01-01");
const DAYS = 730;
const BALANCE = 100_000;

function growing(annualRate: u.Value, annualVolatility: u.Value, interval: string, days = DAYS): ForecastInput {
  return {
    start: START,
    end: START + days,
    interval,
    accounts: [{ id: "fund", snapshots: [{ day: START, balance: u.fixed(BALANCE) }], growth: { kind: "models", models: [{ kind: "lognormal", start: 0, end: null, annualRate, annualVolatility }] } }],
    transfers: [],
  };
}

/** The last reported point of the first series. */
function last(result: ForecastResult) {
  const series = result.series[0]!;
  const at = result.days.length - 1;
  return { day: result.days[at]!, mean: series.mean[at]!, quantiles: series.quantiles.map((q) => q[at]!) };
}

// The share of a standard normal distribution below these: 10 %, 50 %, 90 %.
const SHARES = [0.1, 0.5, 0.9];
const Z = [-1.2815515655446004, 0, 1.2815515655446004];
const density = (z: number) => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

// 20,480 futures in 80 chunks. Each interval gives the leaps another length: a month, 2 days (and 1 or 3 at a month's end), or none.
const FUTURES = 20_480;
const WAYS: [string, string, RunSettings][] = [
  ["day by day", "*-*-01", { speed: "daily" }],
  ["a month at once", "*-*-01", {}],
  ["two days at once", "*-*-*/2", {}],
];

for (const [name, interval, settings] of WAYS) {
  test(`a fund with a fixed return and volatility ends where the lognormal distribution says, ${name}`, () => {
    // In one chunk, so that the quantiles are the futures' own and not a sketch's.
    const got = last(runForecast(growing(u.fixed(0.07), u.fixed(0.15), interval), { mode: "paths", samples: FUTURES, seed: 1, quantiles: SHARES }, { ...settings, chunk: FUTURES }));
    // A day's log return is normal with these, and the days are independent.
    const mu = 0.07 / 365;
    const sigma = 0.15 / Math.sqrt(365);
    const days = got.day - START + 1;
    const spread = sigma * Math.sqrt(days);
    const mean = BALANCE * Math.exp(days * (mu + (sigma * sigma) / 2));
    const deviation = mean * Math.sqrt(Math.exp(days * sigma * sigma) - 1);
    // 5 standard errors of the mean of 20,480 futures: 0.75 % of the balance. A right engine fails once in 1.7 million seeds.
    const bound = (5 * deviation) / Math.sqrt(FUTURES);
    assert.ok(Math.abs(got.mean - mean) <= bound, `mean ${got.mean}, expected ${mean} within ${bound}`);
    // The logarithm of a quantile of n samples has the standard error sqrt(p (1 - p) / n) over the normal density there, times the spread.
    const error = (i: number) => (Math.sqrt((SHARES[i]! * (1 - SHARES[i]!)) / FUTURES) / density(Z[i]!)) * spread;
    SHARES.forEach((p, i) => {
      const want = days * mu + Z[i]! * spread;
      const log = Math.log(got.quantiles[i]! / BALANCE);
      assert.ok(Math.abs(log - want) <= 5 * error(i), `the ${p} quantile ${got.quantiles[i]}, expected ${BALANCE * Math.exp(want)}`);
    });
    // The spread itself, from the 10th and the 90th percentile: within 5 standard errors, 3.3 %. Tried with a leap whose
    // variance is 10 % too large, which makes the spread 4.9 % too wide, this is what fails.
    const measured = Math.log(got.quantiles[2]! / got.quantiles[0]!) / (Z[2]! - Z[0]!);
    const allowed = (5 * Math.sqrt(error(0) ** 2 + error(2) ** 2)) / (Z[2]! - Z[0]!);
    assert.ok(Math.abs(measured - spread) <= allowed, `spread ${measured}, expected ${spread} within ${allowed}`);
  });

  test(`a fund whose return and volatility are uncertain too has the mean that the mathematics says, ${name}`, () => {
    const got = last(runForecast(growing(u.normal(0.09, 0.02), u.normal(0.23, 0.03), interval), { mode: "paths", samples: FUTURES, seed: 2 }, settings));
    // pefigo draws the return and the volatility again every day. With a day's mu normal (m, s), its sigma normal (v, w) and
    // r = mu + sigma z: E[e^r] = e^(m + s^2/2) (1 - w^2)^(-1/2) e^(v^2 / (2 (1 - w^2))), and E[e^(2r)] likewise with 2 and 4.
    const m = 0.09 / 365;
    const s = 0.02 / 365;
    const v = 0.23 / Math.sqrt(365);
    const w = 0.03 / Math.sqrt(365);
    const first = (Math.exp(m + (s * s) / 2) * Math.exp((v * v) / (2 * (1 - w * w)))) / Math.sqrt(1 - w * w);
    const second = (Math.exp(2 * m + 2 * s * s) * Math.exp((2 * v * v) / (1 - 4 * w * w))) / Math.sqrt(1 - 4 * w * w);
    const days = got.day - START + 1;
    const mean = BALANCE * first ** days;
    const deviation = BALANCE * Math.sqrt(second ** days - first ** (2 * days));
    // 5 standard errors again: 1.4 % of the balance.
    const bound = (5 * deviation) / Math.sqrt(FUTURES);
    assert.ok(Math.abs(got.mean - mean) <= bound, `mean ${got.mean}, expected ${mean} within ${bound}`);
  });
}

/** Runs a forecast once for each seed, and collects one list of numbers per run with pick. */
function runs(seeds: readonly number[], input: ForecastInput, options: (seed: number) => ForecastOptions, settings: (seed: number) => RunSettings, pick: (result: ForecastResult) => number[]): number[][] {
  return seeds.map((seed) => pick(runForecast(input, options(seed), settings(seed))));
}

/**
 * How far apart two sets of runs are in each of their numbers: the difference
 * of the averages over its standard error, which is measured from how the runs
 * of each set differ among themselves (Welch's t).
 */
function apart(a: number[][], b: number[][]): number[] {
  const stats = (rows: number[][], i: number) => {
    const mean = rows.reduce((sum, row) => sum + row[i]!, 0) / rows.length;
    const variance = rows.reduce((sum, row) => sum + (row[i]! - mean) ** 2, 0) / (rows.length - 1);
    return { mean, error: variance / rows.length };
  };
  return a[0]!.map((_, i) => {
    const x = stats(a, i);
    const y = stats(b, i);
    const error = Math.sqrt(x.error + y.error);
    return error === 0 ? (x.mean === y.mean ? 0 : Infinity) : (x.mean - y.mean) / error;
  });
}

const seeds = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

test("a volatility that is very uncertain, where the leap's own mathematics shows: the mean it says, and day by day's quantiles", () => {
  // A day's sigma is normal (v, w) with w three quarters of v, so that the chi-squared part of a leap's variance,
  // which is next to nothing for a real fund, is a third of it.
  const fund = (interval: string) => growing(u.normal(0.05, 0.03), u.normal(0.2, 0.15), interval, 200);
  const m = 0.05 / 365;
  const s = 0.03 / 365;
  const v = 0.2 / Math.sqrt(365);
  const w = 0.15 / Math.sqrt(365);
  const first = (Math.exp(m + (s * s) / 2) * Math.exp((v * v) / (2 * (1 - w * w)))) / Math.sqrt(1 - w * w);
  const second = (Math.exp(2 * m + 2 * s * s) * Math.exp((2 * v * v) / (1 - 4 * w * w))) / Math.sqrt(1 - 4 * w * w);
  for (const [name, interval, settings] of WAYS) {
    const got = last(runForecast(fund(interval), { mode: "paths", samples: FUTURES, seed: 3 }, settings));
    const days = got.day - START + 1;
    const mean = BALANCE * first ** days;
    const bound = (5 * BALANCE * Math.sqrt(second ** days - first ** (2 * days))) / Math.sqrt(FUTURES);
    assert.ok(Math.abs(got.mean - mean) <= bound, `${name}: mean ${got.mean}, expected ${mean} within ${bound}`);
  }
  // The quantiles have no formula. 12 runs of 2,048 futures each way, on a day they all report: the 6th, by the month, every 2 days and every 3.
  const shares = [0.02, 0.1, 0.5, 0.9, 0.98];
  const pick = (result: ForecastResult) => {
    const at = result.days.indexOf(dayOf("2027-07-06"));
    assert.ok(at >= 0);
    return [result.series[0]!.mean[at]!, ...result.series[0]!.quantiles.map((q) => q[at]!)];
  };
  const options = (seed: number): ForecastOptions => ({ mode: "paths", samples: 2048, seed, quantiles: shares });
  const daily = runs(seeds(700, 12), fund("*-*-06"), options, () => ({ speed: "daily" }), pick);
  for (const [interval, from] of [
    ["*-*-06", 800],
    ["*-*-*/2", 900],
    ["*-*-*/3", 1000],
  ] as const) {
    const distances = apart(runs(seeds(from, 12), fund(interval), options, () => ({}), pick), daily);
    const worst = Math.max(...distances.map(Math.abs));
    // 6 numbers of about 22 degrees of freedom each: 1.7, 1.1 and 1.3 with these seeds, and beyond 5 once in
    // 20,000. Tried with the chi-squared part left out, the quantiles by the month are up to 20 apart.
    if (process.env.SHOW) console.log("wide", interval, worst, distances.map((d) => d.toFixed(1)).join(" "));
    assert.ok(worst < 5, `${interval}: the worst is ${worst} standard errors apart: ${distances.map((d) => d.toFixed(1))}`);
  }
});

test("several days at once give futures as likely as day by day: means and quantiles of a whole household agree", () => {
  const input = zoo();
  const options = (seed: number): ForecastOptions => ({ mode: "paths", samples: 512, seed, quantiles: SHARES });
  // The mean and three quantiles of every account on four of the reported days.
  const pick = (result: ForecastResult) => {
    const days = [0, 8, 16, result.days.length - 1];
    return result.series.flatMap((s) => days.flatMap((d) => [s.mean[d]!, ...s.quantiles.map((q) => q[d]!)]));
  };
  // 12 runs of 512 futures each way, with seeds of their own.
  const daily = runs(seeds(100, 12), input, options, () => ({ speed: "daily" }), pick);
  const leaps = runs(seeds(200, 12), input, options, () => ({}), pick);
  const distances = apart(leaps, daily);
  assert.equal(distances.length, 16 * 4 * 4);
  const worst = Math.max(...distances.map(Math.abs));
  // 256 numbers, each a t of about 22 degrees of freedom: the largest is around 3 when the two ways agree
  // (2.4 with these seeds), and beyond 5 once in 20,000 numbers.
  if (process.env.SHOW) console.log("leaps", worst);
  assert.ok(worst < 5, `the worst is ${worst} standard errors apart`);
  // What is fixed is the same number in every run of both.
  for (const id of ZOO_FIXED) {
    const at = input.accounts.findIndex((a) => a.id === id) * 16;
    for (const row of [...daily, ...leaps]) assert.deepEqual(row.slice(at, at + 16), daily[0]!.slice(at, at + 16), id);
  }
});

test("redrawing has the means of following futures, where every step is linear", () => {
  // 200 days of the household. An ISK's tax, a limit and the daily power of an uncertain rate are not linear,
  // so their accounts' means may differ between the two ways, and are left out.
  const input = { ...zoo(), end: dayOf("2027-08-03") };
  const linear = ["cash", "spread cash", "savings", "spread savings", "fund", "uncertain return", "uncertain volatility", "uniform fund", "still", "still, uncertain return", "two models"];
  const pick = (result: ForecastResult) => linear.map((id) => result.series[input.accounts.findIndex((a) => a.id === id)]!.mean.at(-1)!);
  // 16 runs of 256 each way. Redrawn, the runs differ far more among themselves than 256 futures do,
  // since every operation draws its samples again from the last: the measured spread is what the bound counts in.
  const followed = runs(seeds(300, 16), input, (seed) => ({ mode: "paths", samples: 256, seed }), () => ({}), pick);
  const redrawn = runs(seeds(400, 16), input, (seed) => ({ mode: "redraw", samples: 256, seed }), () => ({}), pick);
  const distances = apart(redrawn, followed);
  const worst = Math.max(...distances.map(Math.abs));
  // 11 numbers of about 30 degrees of freedom: 1.8 with these seeds, beyond 5 once in 40,000.
  if (process.env.SHOW) console.log("redraw", worst);
  assert.ok(worst < 5, `the worst is ${worst} standard errors apart: ${distances.map((d) => d.toFixed(1))}`);
  // What is fixed is the same number both ways, to the last digit.
  for (const id of ["savings", "still"]) {
    const at = linear.indexOf(id);
    for (const row of [...followed, ...redrawn]) assert.equal(row[at], followed[0]![at], id);
  }
});

test("redrawing with the forecast's own random numbers is redrawing with pefigo's: the same means and bounds", () => {
  // pefigo's own way to the letter, with Go's generator, against the same way with sfc32 and its faster arithmetic,
  // which is the one a forecast uses. 20 runs of 128 samples each, over 120 days of the household.
  const input = { ...zoo(), end: dayOf("2027-05-15") };
  const pick = (result: ForecastResult) => result.series.flatMap((s) => [s.mean.at(-1)!, ...s.quantiles.map((q) => q.at(-1)!)]);
  const options = (seed: number): ForecastOptions => ({ mode: "redraw", samples: 128, seed, quantiles: SHARES });
  const own = runs(seeds(500, 20), input, options, () => ({}), pick);
  const pefigo = runs(seeds(600, 20), input, options, (seed) => ({ literal: true, random: () => new GoRand(seed) }), pick);
  const distances = apart(own, pefigo);
  assert.equal(distances.length, 16 * 4);
  const worst = Math.max(...distances.map(Math.abs));
  // 64 numbers of about 38 degrees of freedom: 2.4 with these seeds, beyond 5 once in 80,000.
  if (process.env.SHOW) console.log("gorand", worst);
  assert.ok(worst < 5, `the worst is ${worst} standard errors apart`);
});
