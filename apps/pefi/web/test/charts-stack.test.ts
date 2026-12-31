import assert from "node:assert/strict";
import { test } from "node:test";
import { areaPath, linePath, stackPath } from "../src/ui/charts/path.ts";
import { columns, runs, sample, stack, withCrossings } from "../src/ui/charts/stack.ts";

const row = (...values: number[]) => Float64Array.from(values);

test("positive values stack upwards and negative ones downwards", () => {
  const savings = row(100, 200, 300);
  const mortgage = row(-500, -400, -300);
  const funds = row(50, 50, 50);
  const loans = row(-10, 0, -20);
  const s = stack([savings, mortgage, funds, loans]);
  assert.deepEqual([...s.top], [150, 250, 350]);
  assert.deepEqual([...s.bottom], [-510, -400, -320]);
  // Funds are on top of the savings, and untouched by the mortgage in between.
  assert.deepEqual([...s.bases[2]!.up], [100, 200, 300]);
  // The loans hang below the mortgage.
  assert.deepEqual([...s.bases[3]!.down], [-500, -400, -300]);
  assert.deepEqual([...s.bases[0]!.up], [0, 0, 0]);
});

test("the sum of a stack is its top and its bottom together", () => {
  const rows = [row(10, -5, 3), row(-2, 8, -9), row(4, 4, 4)];
  const s = stack(rows);
  for (let i = 0; i < 3; i++) assert.equal(s.top[i]! + s.bottom[i]!, rows.reduce((sum, r) => sum + r[i]!, 0));
});

test("a series that changes sign within a column is stacked by its sign there", () => {
  const credit = row(100, -100);
  const other = row(50, 50);
  const s = stack([credit, other]);
  assert.deepEqual([...s.bases[1]!.up], [100, 0]);
  assert.deepEqual([...s.top], [150, 50]);
  assert.deepEqual([...s.bottom], [0, -100]);
});

test("a day is added where a series goes through zero", () => {
  const { days, rows } = withCrossings([0, 10, 20], [row(100, -100, -100), row(10, 20, 30)]);
  assert.deepEqual(days, [0, 5, 10, 20]);
  assert.deepEqual([...rows[0]!], [100, 0, -100, -100]);
  assert.deepEqual([...rows[1]!], [10, 15, 20, 30]);
});

test("two series through zero between the same days each get their day", () => {
  const { days, rows } = withCrossings([0, 10], [row(30, -10), row(-10, 30)]);
  assert.deepEqual(days, [0, 2.5, 7.5, 10]);
  assert.deepEqual([...rows[0]!], [30, 20, 0, -10]);
  assert.deepEqual([...rows[1]!], [-10, 0, 20, 30]);
});

test("nothing is added where nothing crosses, and touching zero is no crossing", () => {
  const { days, rows } = withCrossings([0, 10, 20], [row(5, 0, 5), row(-1, -2, -3)]);
  assert.deepEqual(days, [0, 10, 20]);
  assert.deepEqual([...rows[0]!], [5, 0, 5]);
});

test("a series is sampled along its line, and is nothing outside its days", () => {
  const points = [{ day: 10, value: 100 }, { day: 20, value: 200 }, { day: 40, value: 0 }];
  assert.deepEqual([...sample(points, [0, 10, 15, 20, 30, 40, 50])], [0, 100, 150, 200, 100, 0, 0]);
  assert.deepEqual([...sample([], [1, 2])], [0, 0]);
  assert.deepEqual([...sample(points, [35, 40])], [50, 0]);
});

test("a stack's days are the last of each part, with the first, the last and those that must stay", () => {
  const days = Array.from({ length: 100 }, (_, i) => i);
  assert.deepEqual(columns(days, 0, 99, 4), [0, 24, 49, 74, 99]);
  assert.deepEqual(columns(days, 0, 99, 4, [30]), [0, 24, 30, 49, 74, 99]);
  assert.deepEqual(columns([1, 2, 3], 0, 99, 4), [1, 2, 3]);
});

test("stretches on one side of zero start and end in a point", () => {
  assert.deepEqual(runs(row(0, 0, 5, 6, 0, 0, -3, -4)), [{ from: 1, to: 4, sign: 1 }, { from: 5, to: 7, sign: -1 }]);
  assert.deepEqual(runs(row(5, 0, -5)), [{ from: 0, to: 1, sign: 1 }, { from: 1, to: 2, sign: -1 }]);
  assert.deepEqual(runs(row(0, 0, 0)), []);
  assert.deepEqual(runs(row(1, 2, 3)), [{ from: 0, to: 2, sign: 1 }]);
  // Between two places only.
  assert.deepEqual(runs(row(1, 2, 3, 4), 1, 2), [{ from: 1, to: 2, sign: 1 }]);
});

test("a line and an area as paths", () => {
  assert.equal(linePath([0, 10, 20], [5, 6.04, 7.26]), "M0 5L10 6L20 7.3");
  assert.equal(linePath([0, 10, 20], [5, 6, 7], 1, 2), "M10 6L20 7");
  assert.equal(linePath([0], [5]), "");
  assert.equal(areaPath([0, 10], [1, 2], [8, 9]), "M0 1L10 2L10 9L0 8Z");
  assert.equal(areaPath([0], [1], [8]), "");
});

test("an area of a stack is one shape for each side of zero", () => {
  const xs = [0, 10, 20];
  const credit = row(100, 0, -100);
  const s = stack([row(50, 50, 50), credit]);
  const y = (v: number) => 200 - v;
  // Above zero it is on top of the first series, and ends in a point on it. Below zero it hangs from zero.
  assert.equal(stackPath(xs, credit, s.bases[1]!, y), "M0 50L10 150L10 150L0 150Z" + "M10 200L20 300L20 200L10 200Z");
  assert.equal(stackPath(xs, row(0, 0, 0), s.bases[0]!, y), "");
  // The first series from its second day on.
  assert.equal(stackPath(xs, row(50, 50, 50), s.bases[0]!, y, 1, 2), "M10 150L20 150L20 200L10 200Z");
});
