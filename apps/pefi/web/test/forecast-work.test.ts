// What the Web Worker does with a forecast, run here as it is: the household
// of the owner's size, with the real engine.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startForecast } from "../src/calc/plans/index.ts";
import type { Job, Points, Update } from "../src/forecast/job.ts";
import { EVERY_MS, forecastWork } from "../src/forecast/work.ts";
import { rateKey } from "../src/tax/answers.ts";
import { ownerBook, ownerPlainGiven } from "./calc-cases-owner.ts";

const book = ownerBook();
const given = ownerPlainGiven();

function worked(job: Job, tick = 0): { updates: Update[]; results: Points[] } {
  const updates: Update[] = [];
  let time = 0;
  // A clock that moves with every look at it, so that the test doesn't depend on how fast it runs.
  forecastWork(job, (update) => updates.push(update), () => (time += tick));
  return { updates, results: updates.flatMap((u) => ("points" in u ? [u.points] : [])) };
}

test("following futures: the setup, a first whole forecast, more of them, and the last is the engine's own", () => {
  const params = { samples: 1000, duration: 120 };
  const { updates, results } = worked({ book, given, params }, EVERY_MS);
  assert.ok("setup" in updates[0]!);
  assert.equal((updates[0] as { setup: { start: string } }).setup.start, "2026-12-03");
  assert.deepEqual(results.map((r) => r.samples), [256, 512, 768, 1000]);
  assert.deepEqual(results.map((r) => r.done), [false, false, false, true]);
  for (const r of results) {
    assert.equal(r.of, 1000);
    assert.equal(r.reported, r.days.length, "every day is there from the first result on");
    assert.ok(r.series.every((line) => line.mean.every(Number.isFinite)));
  }
  const { run } = startForecast({ book, given, params });
  while (!run.done) run.step();
  const own = run.result();
  const last = results.at(-1)!;
  assert.deepEqual(last.days, own.days);
  assert.deepEqual(last.series.map((line) => [line.id, [...line.mean], line.quantiles.map((q) => [...q])]), own.series.map((s) => [s.id, [...s.mean], s.quantiles.map((q) => [...q])]));
});

test("results in between come no more often than every quarter of a second", () => {
  // The clock stands still: only the first and the last are sent.
  const { results } = worked({ book, given, params: { samples: 1000, duration: 120 } }, 0);
  assert.deepEqual(results.map((r) => r.samples), [256, 1000]);
});

test("the same question gives the same forecast, and another seed another one", () => {
  const ask = (seed?: number) => worked({ book, given, params: { samples: 512, duration: 400, groupBy: "total", ...(seed !== undefined && { seed }) } }).results.at(-1)!.series[0]!.mean;
  assert.deepEqual([...ask()], [...ask()]);
  assert.deepEqual([...ask()], [...ask(0)]);
  assert.notDeepEqual([...ask()], [...ask(1)]);
});

test("the sum that the Overview's band needs is the forecast in total, from the same futures", () => {
  const params = { samples: 512, duration: 400, quantiles: [] };
  const { results } = worked({ book, given, params, band: 0.8 });
  const last = results.at(-1)!;
  assert.equal(last.sum!.quantiles.length, 2);
  assert.ok(last.series.every((line) => line.quantiles.length === 0), "the Account Types have what was asked for: only means");
  const types = worked({ book, given, params }).results.at(-1)!;
  assert.deepEqual(last.series.map((line) => [...line.mean]), types.series.map((line) => [...line.mean]), "and the same means as without the sum");
  const total = worked({ book, given, params: { ...params, groupBy: "total", quantiles: [0.1, 0.9] } }).results.at(-1)!.series[0]!;
  // The accounts are added up in another order, so the last digits may differ.
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.abs(b), `${a} and ${b}`);
  last.sum!.mean.forEach((v, i) => near(v, total.mean[i]!));
  // The low bound of 0.8 is a hair under a tenth, as pefigo works it out.
  last.sum!.quantiles[0]!.forEach((v, i) => assert.ok(Math.abs(v - total.quantiles[0]![i]!) <= 1e-6 * Math.abs(v)));
  last.sum!.quantiles[1]!.forEach((v, i) => near(v, total.quantiles[1]![i]!));
  for (let i = 0; i < last.days.length; i++) assert.ok(last.sum!.quantiles[0]![i]! <= last.sum!.mean[i]! && last.sum!.mean[i]! <= last.sum!.quantiles[1]![i]!);
});

test("redrawing, as pefigo does: the days come one by one", () => {
  const { results } = worked({ book, given, params: { samples: 2000, duration: 500, mode: "redraw", groupBy: "total" } }, EVERY_MS);
  assert.ok(results.length > 2);
  const reported = results.map((r) => r.reported);
  assert.deepEqual(reported, [...reported].sort((a, b) => a - b));
  assert.ok(reported[0]! > 0 && reported[0]! < results[0]!.days.length);
  assert.equal(reported.at(-1), results.at(-1)!.days.length);
  assert.ok(results.every((r) => r.samples === 2000));
  const first = results[0]!;
  assert.ok(Number.isFinite(first.series[0]!.mean[first.reported - 1]!) && Number.isNaN(first.series[0]!.mean[first.reported]!));
});

test("a forecast that fails says what Skatteverket's data lacked before it does", () => {
  // The device has the tables, and no tax rate of the home at all.
  const updates: Update[] = [];
  assert.throws(() => forecastWork({ book, given: { ...given, tax: { ...given.tax, rates: {} } }, params: {} }, (update) => updates.push(update)), /loading the Forecast: .*tax rate of MADEUP/);
  assert.equal(updates.length, 1);
  const missing = (updates[0] as { missing: readonly object[] }).missing;
  assert.ok(missing.length > 0 && missing.every((question) => "home" in question));
});

test("a year without its tax rate is taxed by another, and the forecast says what it lacked", () => {
  const rates = { ...given.tax.rates };
  delete rates[rateKey({ kommun: "MADEUP", forsamling: "MADEUP FÖRSAMLING" }, 2026)];
  const { updates, results } = worked({ book, given: { ...given, tax: { ...given.tax, rates } }, params: { samples: 256, duration: 60 } });
  assert.deepEqual((updates[0] as { missing: unknown[] }).missing, [{ home: { kommun: "MADEUP", forsamling: "MADEUP FÖRSAMLING", churchMember: false }, year: 2026 }]);
  assert.equal(results.at(-1)!.done, true);
});

test("an economy without a balance has a setup and no points", () => {
  const empty = { ...book, balance: [] };
  const { updates, results } = worked({ book: empty, given, params: {} });
  assert.equal((updates[0] as { setup: { start: string | null } }).setup.start, null);
  assert.equal(results.length, 1);
  assert.equal(results[0]!.days.length, 0);
  assert.equal(results[0]!.done, true);
});
