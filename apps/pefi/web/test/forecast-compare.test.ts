// The two ways of sampling next to each other: what is asked for, and how
// much the result moves from one run to the next.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bounds } from "../src/calc/plans/index.ts";
import type { Forecast } from "../src/forecast/follow.ts";
import { forecastKey } from "../src/forecast/key.ts";
import { RUNS, WAYS, compared, comparisonAsked, spreadOf } from "../src/screens/future/forecast/compare.ts";
import { ownerBook, ownerPlainGiven } from "./calc-cases-owner.ts";

const total = { duration: 365, interval: "*-*-28", groupBy: "total" as const, samples: 2000, quantiles: bounds(0.8) };

test("every way is asked for eight times, with a seed of its own each time", () => {
  const asked = comparisonAsked(total);
  assert.equal(asked.length, RUNS * 2);
  assert.deepEqual(asked.map((a) => a.params.mode ?? "paths"), [...Array(RUNS).fill("paths"), ...Array(RUNS).fill("redraw")]);
  assert.deepEqual(asked.map((a) => a.params.seed ?? 0), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(asked.every((a) => a.params.groupBy === "total" && a.params.samples === 2000 && a.band === undefined));
  assert.deepEqual(WAYS.map((w) => [w.mode, w.who]), [["paths", "pefi"], ["redraw", "pefigo’s way"]]);
});

test("the first followed run is the page's own forecast in total, so they share one run", () => {
  const made = { book: ownerBook(), given: ownerPlainGiven() };
  const keys = comparisonAsked(total).map((asked) => forecastKey(made, asked, "v"));
  assert.equal(keys[0], forecastKey(made, { params: total }, "v"));
  assert.equal(new Set(keys).size, RUNS * 2);
});

test("how much runs differ: their lowest and highest, and the standard deviation of the runs themselves", () => {
  assert.equal(spreadOf([]), undefined);
  assert.deepEqual(spreadOf([5]), { runs: 1, lowest: 5, highest: 5, mean: 5, deviation: 0, share: 0 });
  // 2, 4, 4, 4, 5, 5, 7, 9: the mean is 5 and the squares of the distances add up to 32, so the deviation is 2.
  assert.deepEqual(spreadOf([2, 4, 4, 4, 5, 5, 7, 9]), { runs: 8, lowest: 2, highest: 9, mean: 5, deviation: 2, share: 0.4 });
  // A share of a negative mean is of its size, and there is none of nothing.
  assert.equal(spreadOf([-2, -4, -4, -4, -5, -5, -7, -9])!.share, 0.4);
  assert.equal(spreadOf([-1, 1])!.share, undefined);
});

/** A run as a screen sees it, which ended with this Net Worth. */
function run(end: number | undefined, more: Partial<Forecast> = {}): Forecast {
  const worked = end === undefined ? undefined : { days: [20820, 20850, 20880], reported: 3, samples: 2000, of: 2000, done: true, series: [{ id: "total", mean: Float64Array.from([1, 2, end]), quantiles: [Float64Array.from([0, 1, end - 10]), Float64Array.from([2, 3, end + 10])] }] };
  return { points: worked, running: end === undefined, progress: end === undefined ? 0 : 1, again: false, kept: false, missing: [], retry: () => {}, ...(end !== undefined && { tookMs: 100 }), ...more } as Forecast;
}

test("each way has its first run's end with its band, and the spread of the runs that are finished", () => {
  const followed = [100, 102, 98, 100].map((end) => run(end));
  const redrawn = [run(90, { tookMs: 900 }), run(130, { tookMs: 1100 }), run(undefined), run(undefined)];
  const [a, b] = compared([...followed, ...redrawn], 4);
  assert.equal(a!.way.mode, "paths");
  assert.equal(a!.finished, 4);
  assert.deepEqual({ value: a!.first!.value, lo: a!.first!.lo, hi: a!.first!.hi }, { value: 100, lo: 90, hi: 110 });
  assert.deepEqual([a!.spread!.lowest, a!.spread!.highest, a!.spread!.mean], [98, 102, 100]);
  assert.ok(Math.abs(a!.spread!.deviation - Math.sqrt(2)) < 1e-12);
  assert.equal(a!.runMs, 100);
  assert.equal(b!.way.mode, "redraw");
  assert.equal(b!.finished, 2);
  assert.deepEqual([b!.spread!.runs, b!.spread!.mean, b!.spread!.deviation, b!.runMs], [2, 110, 20, 1000]);
});

test("a run that is being worked out again, or failed, doesn't count as finished", () => {
  const [a] = compared([run(100, { again: true }), run(100, { error: "no" }), run(104), run(96)], 4);
  assert.equal(a!.finished, 2);
  assert.equal(a!.first, undefined);
  assert.deepEqual([a!.spread!.lowest, a!.spread!.highest], [96, 104]);
});
