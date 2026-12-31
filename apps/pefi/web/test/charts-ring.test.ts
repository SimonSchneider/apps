import assert from "node:assert/strict";
import { test } from "node:test";
import { OTHER, arcPath, ringArcs } from "../src/ui/charts/ring.ts";

const part = (id: string, value: number, color?: string) => ({ id, name: id, value, color });

test("the arcs go once around, in the order of the parts", () => {
  const { total, arcs } = ringArcs([part("a", 50), part("b", 30), part("c", 20)]);
  assert.equal(total, 100);
  assert.deepEqual(arcs.map((a) => [a.id, a.start, a.end, a.share]), [["a", 0, 0.5, 0.5], ["b", 0.5, 0.8, 0.3], ["c", 0.8, 1, 0.2]]);
});

test("two or more small parts become one arc at the end", () => {
  const { arcs } = ringArcs([part("big", 950), part("s1", 15), part("mid", 25), part("s2", 10)]);
  assert.deepEqual(arcs.map((a) => a.id), ["big", "mid", OTHER]);
  assert.deepEqual(arcs.at(-1)!.parts, ["s1", "s2"]);
  assert.equal(arcs.at(-1)!.value, 25);
  assert.equal(arcs.at(-1)!.paint, undefined);
  assert.equal(arcs.at(-1)!.end, 1);
});

test("a single small part keeps its own arc", () => {
  const { arcs } = ringArcs([part("big", 990), part("small", 10)]);
  assert.deepEqual(arcs.map((a) => a.id), ["big", "small"]);
});

test("parts that aren't above zero are not in the ring", () => {
  const { total, arcs } = ringArcs([part("a", 60), part("debt", -500), part("none", 0), part("b", 40)]);
  assert.equal(total, 100);
  assert.deepEqual(arcs.map((a) => a.id), ["a", "b"]);
  assert.deepEqual(ringArcs([part("debt", -500)]), { total: 0, arcs: [] });
  assert.deepEqual(ringArcs([]), { total: 0, arcs: [] });
});

test("a part keeps its color when others are left out, and its own color comes first", () => {
  const { arcs } = ringArcs([part("a", 60), part("none", 0), part("b", 40), part("c", 40, "#D32F2F")]);
  assert.equal(arcs[0]!.paint!.color, "var(--chart-1)");
  assert.equal(arcs[1]!.paint!.color, "var(--chart-3)");
  assert.deepEqual(arcs[2]!.paint, { color: "#D32F2F", own: true, second: false });
});

test("an arc from the top a quarter around", () => {
  assert.equal(arcPath(100, 100, 50, 100, 0, 0.25), "M100 0A100 100 0 0 1 200 100L150 100A50 50 0 0 0 100 50Z");
});

test("more than half around takes the long way", () => {
  assert.match(arcPath(100, 100, 50, 100, 0, 0.75), /^M100 0A100 100 0 1 1 0 100L50 100A50 50 0 1 0 100 50Z$/);
});

test("a gap is as wide at the inner edge as at the outer", () => {
  const d = arcPath(0, 0, 50, 100, 0, 0.25, 4);
  const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  // The first point is on the outer edge and the last on the inner, both two pixels from where the arc would start.
  assert.ok(Math.abs(numbers[0]! - 2) < 0.01, d);
  assert.ok(Math.abs(numbers.at(-2)! - 2) < 0.01, d);
});

test("a whole is two halves, and a sliver thinner than its gap is still a shape", () => {
  assert.equal((arcPath(100, 100, 50, 100, 0, 1).match(/A/g) ?? []).length, 4);
  assert.doesNotMatch(arcPath(100, 100, 50, 100, 0.5, 0.501, 4), /NaN/);
});
