import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { type Point, indexAt, join, lastPerPeriod, nearest, pointAt, thin, unionDays } from "../src/ui/charts/points.ts";

const points: Point[] = [
  { day: 10, value: 100 },
  { day: 20, value: 200 },
  { day: 40, value: 0, lo: -100, hi: 100 },
];

test("the last point on or before a day", () => {
  assert.equal(indexAt(points, 9), -1);
  assert.equal(indexAt(points, 10), 0);
  assert.equal(indexAt(points, 19.9), 0);
  assert.equal(indexAt(points, 20), 1);
  assert.equal(indexAt(points, 99), 2);
  assert.equal(indexAt([], 5), -1);
});

test("a value between two points is on the line between them", () => {
  assert.equal(pointAt(points, 10)?.value, 100);
  assert.equal(pointAt(points, 15)?.value, 150);
  assert.equal(pointAt(points, 30)?.value, 100);
  assert.equal(pointAt(points, 9), undefined);
  assert.equal(pointAt(points, 41), undefined);
});

test("a band opens at the last point without one", () => {
  assert.deepEqual(pointAt(points, 30), { day: 30, value: 100, lo: 50, hi: 150 });
  assert.deepEqual(pointAt(points, 15), { day: 15, value: 150 });
  assert.deepEqual(pointAt(points, 40), { day: 40, value: 0, lo: -100, hi: 100 });
});

test("history and forecast become one line, and the forecast wins where they overlap", () => {
  const history = [{ day: 1, value: 1 }, { day: 5, value: 5 }, { day: 9, value: 9 }];
  const forecast = [{ day: 9, value: 90 }, { day: 12, value: 120 }];
  const joined = join(history, forecast);
  assert.deepEqual(joined.points.map((p) => p.value), [1, 5, 90, 120]);
  assert.equal(joined.split, 1);
  assert.deepEqual(join(history), { points: history, split: 2 });
  assert.equal(join([], forecast).split, -1);
});

test("thinning keeps the first, lowest, highest and last point of each column", () => {
  // Ten days per column. The spike on day 13 and the dip on day 27 must stay.
  const many: Point[] = Array.from({ length: 4000 }, (_, i) => ({ day: i / 100, value: i === 1300 ? 999 : i === 2700 ? -999 : i % 7 }));
  const thinned = thin(many, 0, 40, 4);
  assert.ok(thinned.length <= 16);
  assert.ok(thinned.some((p) => p.value === 999));
  assert.ok(thinned.some((p) => p.value === -999));
  assert.equal(thinned[0], many[0]);
  assert.equal(thinned.at(-1), many.at(-1));
  for (let i = 1; i < thinned.length; i++) assert.ok(thinned[i]!.day > thinned[i - 1]!.day);
});

test("thinning leaves few points alone, and keeps one outside either end", () => {
  const some: Point[] = Array.from({ length: 10 }, (_, i) => ({ day: i * 10, value: i }));
  assert.deepEqual(thin(some, 0, 90, 300), some);
  assert.deepEqual(thin(some, 25, 55, 300).map((p) => p.day), [20, 30, 40, 50, 60]);
  assert.deepEqual(thin(some, 200, 300, 10), [some.at(-1)]);
  assert.deepEqual(thin([], 0, 10, 10), []);
});

test("2,000 points a series on a phone become at most four a pixel", () => {
  const history: Point[] = Array.from({ length: 2000 }, (_, i) => ({ day: i, value: Math.sin(i / 30) * 1000 + (i % 13) }));
  const thinned = thin(history, 0, 1999, 300);
  assert.ok(thinned.length <= 1200, String(thinned.length));
  assert.ok(thinned.length >= 300);
});

test("the days of several series, each once", () => {
  const a = [{ day: 1, value: 0 }, { day: 3, value: 0 }, { day: 9, value: 0 }];
  const b = [{ day: 2, value: 0 }, { day: 3, value: 0 }, { day: 30, value: 0 }];
  assert.deepEqual(unionDays([a, b], 0, 100), [1, 2, 3, 9, 30]);
  assert.deepEqual(unionDays([a, b], 2, 9), [2, 3, 9]);
  assert.deepEqual(unionDays([], 0, 100), []);
});

test("the nearest day", () => {
  const days = [10, 20, 40];
  assert.equal(nearest(days, -5), 0);
  assert.equal(nearest(days, 14), 0);
  assert.equal(nearest(days, 15), 0);
  assert.equal(nearest(days, 16), 1);
  assert.equal(nearest(days, 31), 2);
  assert.equal(nearest(days, 999), 2);
  assert.equal(nearest([], 5), -1);
});

test("a table's days are thinned as pefigo thins its Balance History", () => {
  const monthly: number[] = [];
  for (let y = 2021; y <= 2026; y++) for (let m = 1; m <= 12; m++) monthly.push(dayOf(`${y}-${String(m).padStart(2, "0")}-28`));
  assert.equal(lastPerPeriod(monthly, 100).length, 72);
  // 72 months in at most 24 rows: every third month, the last of each quarter.
  const quarters = lastPerPeriod(monthly, 24).map(dateOf);
  assert.equal(quarters.length, 24);
  assert.deepEqual(quarters.slice(0, 3), ["2021-03-28", "2021-06-28", "2021-09-28"]);
  assert.equal(quarters.at(-1), "2026-12-28");
  // In at most 10 rows: whole years, and an unfinished one has its latest day.
  assert.deepEqual(lastPerPeriod(monthly.slice(0, -2), 10).map(dateOf), ["2021-12-28", "2022-12-28", "2023-12-28", "2024-12-28", "2025-12-28", "2026-10-28"]);
});
