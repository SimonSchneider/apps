import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { closeTicks, linear, niceTicks, tickCount, timeTicks } from "../src/ui/charts/scale.ts";

test("a scale goes from values to pixels and back", () => {
  const y = linear(0, 100, 200, 0);
  assert.equal(y(0), 200);
  assert.equal(y(25), 150);
  assert.equal(y(100), 0);
  assert.equal(y.invert(150), 25);
  // Nothing to tell apart: everything is at the start.
  const flat = linear(5, 5, 0, 100);
  assert.equal(flat(5), 0);
  assert.equal(flat.invert(40), 5);
});

test("ticks are round numbers that cover the values", () => {
  assert.deepEqual(niceTicks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(0, 87, 4), [0, 25, 50, 75, 100]);
  // Never more steps than asked for: 12.85 million in five steps needs steps of 5 million.
  assert.deepEqual(niceTicks(-3_150_000, 9_700_000, 5), [-5_000_000, 0, 5_000_000, 10_000_000]);
  assert.deepEqual(niceTicks(-3_150_000, 9_700_000, 6), [-5_000_000, -2_500_000, 0, 2_500_000, 5_000_000, 7_500_000, 10_000_000]);
  assert.deepEqual(niceTicks(0, 0.3, 3), [0, 0.1, 0.2, 0.3]);
  assert.deepEqual(niceTicks(0, 1_234_567, 2), [0, 1_000_000, 2_000_000]);
});

test("ticks always have zero between a negative and a positive value", () => {
  for (const [lo, hi, n] of [[-7, 13, 4], [-1e6, 3e7, 6], [-0.2, 0.9, 3], [-999, 1, 5]] as const) {
    const ticks = niceTicks(lo, hi, n);
    assert.ok(ticks.includes(0), `${lo} to ${hi}`);
    assert.ok(ticks[0]! <= lo && ticks.at(-1)! >= hi);
  }
});

test("ticks of values that are all the same still span something", () => {
  assert.deepEqual(niceTicks(0, 0, 4), [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(niceTicks(500, 500, 5), [0, 100, 200, 300, 400, 500]);
  assert.deepEqual(niceTicks(NaN, 1, 5), [0, 1]);
});

test("the number of ticks follows the length", () => {
  assert.equal(tickCount(200, 44), 4);
  assert.equal(tickCount(60, 44), 2);
  assert.equal(tickCount(330, 44), 7);
});

const ticks = (from: string, to: string, width: number) => timeTicks(dayOf(from), dayOf(to), width).map((t) => `${dateOf(t.day)} ${t.label}`);

test("thirty-six years on a phone are labelled every ten years", () => {
  assert.deepEqual(ticks("2021-01-28", "2056-12-28", 300), ["2030-01-01 2030", "2040-01-01 2040", "2050-01-01 2050"]);
});

test("the same on a wide window every two years", () => {
  const wide = ticks("2021-01-28", "2056-12-28", 1100);
  assert.equal(wide.length, 18);
  assert.deepEqual(wide.slice(0, 2), ["2022-01-01 2022", "2024-01-01 2024"]);
});

test("a year has months, with the year in place of January", () => {
  assert.deepEqual(ticks("2026-03-10", "2027-03-10", 300), ["2026-04-01 Apr", "2026-07-01 Jul", "2026-10-01 Oct", "2027-01-01 2027"]);
});

test("months of one year say the year once", () => {
  assert.deepEqual(ticks("2026-03-10", "2026-09-10", 400), ["2026-04-01 Apr\u00a02026", "2026-05-01 May", "2026-06-01 Jun", "2026-07-01 Jul", "2026-08-01 Aug", "2026-09-01 Sep"]);
});

test("a few weeks have days", () => {
  assert.deepEqual(ticks("2026-12-01", "2026-12-31", 300), ["2026-12-03 3\u00a0Dec", "2026-12-10 10\u00a0Dec", "2026-12-17 17\u00a0Dec", "2026-12-24 24\u00a0Dec", "2026-12-31 31\u00a0Dec"]);
});

test("no time or no width has no ticks", () => {
  assert.deepEqual(ticks("2026-12-01", "2026-12-01", 300), []);
  assert.deepEqual(ticks("2026-01-01", "2026-12-01", 0), []);
});

test("labels never come closer than their gap", () => {
  for (const width of [200, 326, 480, 760, 1180]) {
    for (const [from, to] of [["2021-01-01", "2026-12-31"], ["2024-06-01", "2056-12-31"], ["2026-01-01", "2026-12-31"], ["2026-11-20", "2026-12-31"]] as const) {
      const [a, b] = [dayOf(from), dayOf(to)];
      const xs = timeTicks(a, b, width).map((t) => ((t.day - a) / (b - a)) * width);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i]! - xs[i - 1]! >= 40, `${from} to ${to} at ${width}: ${xs[i]! - xs[i - 1]!}`);
      assert.ok(xs.length >= 1, `${from} to ${to} at ${width}`);
    }
  }
});

test("a close axis ends a little after the values, on a round number only when that is as near", () => {
  assert.deepEqual(closeTicks(0, 100, 5), { ticks: [0, 20, 40, 60, 80, 100], floor: 0, ceiling: 100 });
  assert.deepEqual(closeTicks(0, 120, 2), { ticks: [0, 50, 100], floor: 0, ceiling: 123.6 });
  // Nothing but zero would be left of -5, 0 and 5 million, so the steps are smaller.
  assert.deepEqual(closeTicks(-3_000_000, 4_000_000, 2).ticks, [-2_500_000, 0, 2_500_000]);
  // Without a range, the axis is the round numbers.
  assert.deepEqual(closeTicks(0, 0, 4), { ticks: [0, 0.25, 0.5, 0.75, 1], floor: 0, ceiling: 1 });
});
