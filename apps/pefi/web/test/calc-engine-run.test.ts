// Running a forecast: in steps and chunks, and the fast ways against the plain one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { paths } from "../src/calc/engine/paths.ts";
import { Sfc32 } from "../src/calc/engine/random.ts";
import { CHUNK, ForecastRun, runForecast } from "../src/calc/engine/run.ts";
import type { ForecastInput, ForecastResult } from "../src/calc/engine/types.ts";
import * as u from "../src/calc/uncertain.ts";
import { type Way, ZOO_FIXED, runInput, zoo } from "./calc-engine-helpers.ts";

const QUANTILES = [0.05, 0.5, 0.95];

function sameResult(a: ForecastResult, b: ForecastResult, what: string): void {
  assert.deepEqual(a.days, b.days);
  assert.equal(a.series.length, b.series.length);
  a.series.forEach((series, i) => {
    const other = b.series[i]!;
    assert.equal(series.id, other.id);
    // deepEqual tells -0 from 0 and takes NaN for NaN: the same numbers to the last bit.
    assert.deepEqual(series.mean, other.mean, `${what}: the means of ${series.id}`);
    assert.deepEqual(series.quantiles, other.quantiles, `${what}: the quantiles of ${series.id}`);
  });
}

test("the fast way of following futures gives the plain arithmetic's numbers to the last digit", () => {
  for (const interval of ["*-*-01", "*-*-*/7"]) {
    const input = zoo(interval);
    for (const [samples, chunk] of [
      [300, 128],
      [200, 256],
    ] as const) {
      const options = { mode: "paths", samples, seed: 11, quantiles: QUANTILES } as const;
      const plain = runForecast(input, options, { chunk, speed: "plain" });
      const daily = runForecast(input, options, { chunk, speed: "daily" });
      sameResult(daily, plain, `${interval}, ${samples} futures`);
      // And the numbers are numbers, of balances that moved.
      for (const series of plain.series) assert.ok(series.mean.every(Number.isFinite), series.id);
    }
  }
});

test("the fast way of redrawing gives the plain arithmetic's numbers to the last digit", () => {
  const fast: Way = { name: "fast", mode: "redraw", config: (seed, samples) => u.redraw(new Sfc32(seed), samples) };
  const plain: Way = { name: "plain", mode: "redraw", config: (seed, samples) => ({ ...u.redraw(new Sfc32(seed), samples), picked: false }) };
  const input = zoo();
  const a = runInput(fast, 150, input, 5);
  const b = runInput(plain, 150, input, 5);
  assert.equal(a.reports.length, 25);
  assert.deepEqual(a.reports, b.reports);
});

test("several days at once leave every number that is the same in all futures as it is: pefigo's", () => {
  const input = zoo();
  const options = { mode: "paths", samples: 300, seed: 3, quantiles: QUANTILES } as const;
  const leaps = runForecast(input, options);
  const daily = runForecast(input, options, { speed: "daily" });
  const redrawn = runForecast(input, { ...options, mode: "redraw" });
  for (const id of ZOO_FIXED) {
    const index = input.accounts.findIndex((a) => a.id === id);
    assert.deepEqual(leaps.series[index]!.mean, daily.series[index]!.mean, id);
    assert.deepEqual(leaps.series[index]!.quantiles, daily.series[index]!.quantiles, id);
    // Redrawn, the mean is the same sum of 300 equal samples, in one piece and not in two chunks.
    assert.deepEqual(leaps.series[index]!.mean, redrawn.series[index]!.mean, id);
  }
  // The others are other futures, and no two ways draw the same.
  const fund = input.accounts.findIndex((a) => a.id === "fund");
  assert.notDeepEqual(leaps.series[fund]!.mean, daily.series[fund]!.mean);
});

test("the same seed gives the same forecast, and another seed another", () => {
  const input = zoo();
  for (const mode of ["paths", "redraw"] as const) {
    const options = { mode, samples: 300, seed: 21, quantiles: QUANTILES } as const;
    const first = runForecast(input, options);
    sameResult(runForecast(input, options), first, mode);
    const other = runForecast(input, { ...options, seed: 22 });
    assert.notDeepEqual(other.series[1]!.mean, first.series[1]!.mean);
    // What is fixed doesn't depend on the seed.
    const savings = input.accounts.findIndex((a) => a.id === "savings");
    assert.deepEqual(other.series[savings]!.mean, first.series[savings]!.mean);
  }
});

test("a run in small steps gives the same as a run in one go, and says how far it is", () => {
  const input = zoo();
  const options = { mode: "paths", samples: 600, seed: 8, quantiles: QUANTILES } as const;
  const whole = runForecast(input, options);
  assert.equal(whole.samples, 600);
  assert.equal(whole.reported, whole.days.length);
  assert.ok(whole.done);

  const run = new ForecastRun(input, options);
  const before = run.result();
  assert.equal(before.samples, 0);
  assert.equal(before.reported, 0);
  assert.ok(!before.done);
  assert.ok(before.series.every((s) => s.mean.every(Number.isNaN)));

  let steps = 0;
  const finished: number[] = [];
  while (!run.done) {
    // About 50 days of a chunk at a time.
    if (run.step(50 * CHUNK)) {
      const sofar = run.result();
      finished.push(sofar.samples);
      // After a chunk every day has a number from the same futures.
      assert.equal(sofar.reported, sofar.days.length);
      assert.ok(sofar.series.every((s) => s.mean.every(Number.isFinite)));
    }
    steps++;
  }
  assert.deepEqual(finished, [256, 512, 600]);
  assert.ok(steps > 30, `${steps} steps`);
  assert.equal(run.step(), false);
  sameResult(run.result(), whole, "in steps");
});

test("the first chunk of a longer run is the forecast of that many futures", () => {
  const input = zoo();
  const few = runForecast(input, { mode: "paths", samples: CHUNK, seed: 8 });
  const run = new ForecastRun(input, { mode: "paths", samples: 10 * CHUNK, seed: 8 });
  while (!run.step());
  // The means are the same sums. (Quantiles would be too, but a single chunk answers them as pefigo does, exactly.)
  run.result().series.forEach((series, i) => assert.deepEqual(series.mean, few.series[i]!.mean));
});

test("redrawn, all samples go through each day together, and the forecast grows from the first day", () => {
  const input = zoo();
  const run = new ForecastRun(input, { mode: "redraw", samples: 300, seed: 8 });
  run.step(300 * 100);
  const part = run.result();
  assert.equal(part.samples, 300);
  assert.ok(part.reported > 0 && part.reported < part.days.length, `${part.reported} of ${part.days.length}`);
  part.series.forEach((s) => s.mean.forEach((x, i) => assert.equal(Number.isFinite(x), i < part.reported)));
  while (!run.done) run.step();
  sameResult(run.result(), runForecast(input, { mode: "redraw", samples: 300, seed: 8 }), "redraw");
});

test("series add up their accounts in order, and say when an account isn't there", () => {
  const input = zoo();
  const options = { mode: "paths", samples: 300, seed: 4 } as const;
  const each = runForecast(input, options);
  const grouped = runForecast(input, {
    ...options,
    series: [
      { id: "fixed", accountIds: ["savings", "still", "limited"] },
      { id: "nothing", accountIds: [] },
      { id: "money", accountIds: ["cash", "spread cash"] },
    ],
  });
  assert.deepEqual(
    grouped.series.map((s) => s.id),
    ["fixed", "nothing", "money"],
  );
  const mean = (id: string) => each.series[input.accounts.findIndex((a) => a.id === id)]!.mean;
  grouped.series[0]!.mean.forEach((x, i) => assert.ok(Math.abs(x - (mean("savings")[i]! + mean("still")[i]! + mean("limited")[i]!)) <= 1e-9 * Math.abs(x)));
  assert.ok(grouped.series[1]!.mean.every((x) => x === 0));
  // The mean of a sum is the sum of the means, up to rounding: the same futures are in both.
  grouped.series[2]!.mean.forEach((x, i) => assert.ok(Math.abs(x - (mean("cash")[i]! + mean("spread cash")[i]!)) <= 1e-9 * Math.abs(x)));
  assert.throws(() => runForecast(input, { ...options, series: [{ id: "x", accountIds: ["no such account"] }] }), /series x has an account that the forecast doesn't: no such account/);
});

test("a forecast needs a sample, and one whose end isn't after its start has no days", () => {
  const input = zoo();
  assert.throws(() => runForecast(input, { mode: "paths", samples: 0, seed: 1 }), /at least one sample/);
  const none = runForecast({ ...input, end: input.start }, { mode: "paths", samples: 10, seed: 1, quantiles: [0.5] });
  assert.deepEqual(none.days, []);
  assert.equal(none.reported, 0);
  assert.ok(none.done);
});

test("every transfer charged is told, in order, once", () => {
  const input: ForecastInput = {
    start: dayOf("2027-01-01"),
    end: dayOf("2027-03-01"),
    interval: "*-*-01",
    accounts: [
      { id: "a", snapshots: [{ day: dayOf("2027-01-01"), balance: u.fixed(1_000) }] },
      { id: "b", snapshots: [] },
    ],
    transfers: [
      { id: "later", fromAccountId: "a", toAccountId: "b", amount: { kind: "fixed", amount: u.uniform(10, 20) }, priority: 2, recurrence: "*-*-10", from: 0, to: null, enabled: true },
      { id: "first", fromAccountId: "", toAccountId: "a", amount: { kind: "fixed", amount: u.fixed(100) }, priority: 1, recurrence: "*-*-10", from: 0, to: null, enabled: true },
    ],
  };
  for (const mode of ["paths", "redraw"] as const) {
    const told: string[] = [];
    runForecast(input, { mode, samples: 600, seed: 1, onTransfer: (from, to, day, amount) => told.push(`${dateOf(day)} ${from}>${to} ${amount.kind}`) });
    // In a future the uncertain amount is drawn before it is told: both sides get that number.
    const uncertain = mode === "paths" ? "empirical" : "uniform";
    assert.deepEqual(told, [`2027-01-10 >a fixed`, `2027-01-10 a>b ${uncertain}`, `2027-02-10 >a fixed`, `2027-02-10 a>b ${uncertain}`]);
  }
});

test("a config that follows futures takes each list's sample of the future it is on", () => {
  const config = paths(new Sfc32(1), 3);
  const list = u.empirical([1, 2, 3]);
  const sum = u.add(config, list, u.empirical([10, 20, 30]));
  assert.deepEqual(sum, u.empirical([11, 22, 33]));
  assert.deepEqual(u.mul(config, list, u.fixed(2)), u.empirical([2, 4, 6]));
  assert.deepEqual(u.sub(config, u.fixed(10), list), u.empirical([9, 8, 7]));
  assert.deepEqual(u.div(config, list, list), u.empirical([1, 1, 1]));
});

/**
 * A household whose growth draws nothing: fixed rates, and lognormal growth
 * without volatility. Its balances are spread, by where they start and by
 * uncertain transfers, so whole stretches of days are worked out at once, and
 * since every way draws the same random numbers, each future must come out
 * the same day by day and by leaps, but for rounding. Everything that makes a
 * day one an account must be up to date on is in it.
 */
function tame(interval: string): ForecastInput {
  const from = dayOf("2027-02-10");
  const spread = (middle: number) => u.uniform(middle * 0.8, middle * 1.2);
  const rate = (annualRate: number, start = 0, end: number | null = null) => ({ kind: "fixed" as const, start, end, annualRate: u.fixed(annualRate) });
  const balance = (value: u.Value) => [{ day: from, balance: value }];
  const accounts: ForecastInput["accounts"] = [
    { id: "pay", snapshots: balance(spread(30_000)) },
    { id: "savings", snapshots: balance(spread(100_000)), growth: { kind: "models", models: [rate(0.03)] } },
    // Paid out to itself by the year, and to another account by the quarter.
    { id: "yearly", snapshots: balance(spread(50_000)), growth: { kind: "models", models: [rate(0.04)] }, cashFlow: { frequency: "*-12-31", destinationId: "" } },
    { id: "loan", snapshots: balance(spread(-900_000)), growth: { kind: "models", models: [rate(0.035)] }, cashFlow: { frequency: "*-*/3-28", destinationId: "savings" } },
    // An ISK, taxed on its quarters, with deposits.
    { id: "isk", snapshots: balance(spread(600_000)), growth: { kind: "models", models: [{ kind: "lognormal", start: 0, end: null, annualRate: u.fixed(0.06) }] }, tax: { kind: "isk", params: [{ from: 0, schablonRanta: 0.0355, fribelopp: 300_000 }] } },
    // One model after another, then a gap without any, then a third.
    { id: "models", snapshots: balance(spread(80_000)), growth: { kind: "models", models: [rate(0.02, 0, dayOf("2027-09-17")), rate(0.07, dayOf("2027-09-17"), dayOf("2028-02-03")), rate(-0.05, dayOf("2028-05-20"))] } },
    { id: "limited", snapshots: balance(spread(20_000)), growth: { kind: "models", models: [rate(0.02)] }, upperLimit: u.fixed(26_000) },
    {
      id: "startup",
      snapshots: [],
      growth: {
        kind: "startup",
        totalShares: u.fixed(1_000),
        ownedShares: u.fixed(100),
        valuation: u.fixed(1_000_000),
        taxRate: u.fixed(0.3),
        discountFactor: u.fixed(0.5),
        purchasePricePerShare: u.fixed(10),
        rounds: [],
        // Shares bought from the savings, sold into them, and an option paid from the ISK.
        shareChanges: [
          { day: dayOf("2027-06-17"), deltaShares: u.fixed(20), totalPrice: u.fixed(4_000), cashAccountId: "savings" },
          { day: dayOf("2028-08-09"), deltaShares: u.fixed(-40), totalPrice: u.fixed(0), cashAccountId: "savings" },
        ],
        options: [{ day: dayOf("2028-03-22"), strikePricePerShare: u.fixed(10), numShares: u.fixed(30), sourceAccountId: "isk" }],
      },
    },
  ];
  const transfer = (id: string, fromAccountId: string, toAccountId: string, amount: ForecastInput["transfers"][number]["amount"], recurrence: string, priority: number, more: { from?: number; to?: number | null } = {}) => ({ id, fromAccountId, toAccountId, amount, priority, recurrence, from: 0, to: null, enabled: true, ...more });
  const amount = (value: u.Value) => ({ kind: "fixed" as const, amount: value });
  return {
    start: from,
    end: dayOf("2029-01-20"),
    interval,
    accounts,
    transfers: [
      transfer("salary", "", "pay", amount(u.normal(30_000, 2_000)), "*-*-25", 1),
      transfer("to savings", "pay", "savings", amount(u.fixed(4_000)), "*-*-26", 2),
      transfer("to isk", "pay", "isk", amount(u.uniform(1_000, 3_000)), "*-*-26", 2),
      transfer("share of savings", "savings", "yearly", { kind: "percent", percent: 0.03 }, "*-*/4-11", 1),
      transfer("share of the isk", "isk", "models", { kind: "percent", percent: 0.01 }, "*-07-03", 1),
      transfer("fill up", "pay", "limited", amount(u.fixed(2_500)), "*-*/2-14", 3),
      transfer("pay off", "pay", "loan", amount(u.fixed(6_000)), "*-*-27", 2, { from: dayOf("2027-05-01"), to: dayOf("2028-07-01") }),
      transfer("spend", "pay", "", amount(u.uniform(9_000, 14_000)), "*-*-28", 4),
      transfer("from models", "models", "pay", amount(u.fixed(700)), "*-*-08", 1),
    ],
  };
}

test("where growth draws nothing, each future is the same day by day and with several days at once", () => {
  // By the week, by the month, and only at the end of the year, where a leap is cut short only by what the accounts need.
  for (const interval of ["*-*-*/7", "*-*-01", "*-12-31"]) {
    const input = tame(interval);
    // One chunk, so that the quantiles are the futures' own and not a sketch's.
    const options = { mode: "paths", samples: 200, seed: 6, quantiles: [0, 0.25, 0.5, 0.75, 1] } as const;
    const daily = runForecast(input, options, { speed: "daily" });
    const leaps = runForecast(input, options);
    sameResult(daily, runForecast(input, options, { speed: "plain" }), interval);
    assert.ok(daily.days.length > 0);
    daily.series.forEach((series, i) => {
      const other = leaps.series[i]!;
      const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a)), `${interval}, ${series.id}, ${what}: ${a} day by day, ${b} by leaps`);
      series.mean.forEach((x, d) => near(x, other.mean[d]!, `mean on ${dateOf(daily.days[d]!)}`));
      series.quantiles.forEach((q, k) => q.forEach((x, d) => near(x, other.quantiles[k]![d]!, `quantile ${k} on ${dateOf(daily.days[d]!)}`)));
    });
    // And they did differ in how they got there: not the same bits everywhere.
    assert.notDeepEqual(
      leaps.series.map((s) => s.mean),
      daily.series.map((s) => s.mean),
    );
  }
});

test("a forecast leaves its accounts up to date, also when its last day isn't reported", () => {
  const input = tame("*-12-31");
  const way = (speed: "daily" | "leaps"): Way => ({ name: speed, mode: "paths", speed, config: (seed, samples) => paths(new Sfc32(seed), samples) });
  const daily = runInput(way("daily"), 50, input).end;
  const leaps = runInput(way("leaps"), 50, input).end;
  daily.forEach((balance, i) => {
    const other = leaps[i]!;
    if (balance.kind !== "empirical") return assert.deepEqual(other, balance, input.accounts[i]!.id);
    assert.ok(other.kind === "empirical");
    balance.samples.forEach((x, k) => assert.ok(Math.abs(x - other.samples[k]!) <= 1e-10 * Math.abs(x), `${input.accounts[i]!.id}: ${x} day by day, ${other.samples[k]} by leaps`));
  });
});
