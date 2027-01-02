import assert from "node:assert/strict";
import { test } from "node:test";
import { atEnd, byPosition, move } from "../order.ts";

test("moving works in every direction, however often", () => {
  let rows = ["a", "b", "c", "d"].map((id, position) => ({ id, position }));
  const apply = (from: number, to: number) => {
    const want = rows.map((r) => r.id);
    want.splice(to, 0, ...want.splice(from, 1));
    const changed = new Map(move(rows, from, to).map((r) => [r.id, r.position]));
    rows = rows.map((r) => ({ id: r.id, position: changed.get(r.id) ?? r.position })).sort(byPosition);
    assert.deepEqual(rows.map((r) => r.id), want);
  };
  for (let from = 0; from < 4; from++) for (let to = 0; to < 4; to++) apply(from, to);
  for (let i = 0; i < 200; i++) apply(3, 1);
});

test("a new row comes after all others", () => {
  assert.equal(atEnd([]), 0);
  assert.equal(atEnd([{ id: "a", position: -3 }, { id: "b", position: 2.5 }]), 3.5);
});

test("rows at the same position are in one order everywhere", () => {
  const rows = [{ id: "b", position: 1 }, { id: "a", position: 1 }, { id: "c", position: 0 }];
  assert.deepEqual(rows.sort(byPosition).map((row) => row.id), ["c", "a", "b"]);
});
