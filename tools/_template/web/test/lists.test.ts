import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder } from "../src/lists.ts";

test("what's left to do comes first", () => {
  const items = [
    { id: "a", done: true, createdAt: 1 },
    { id: "b", done: false, createdAt: 3 },
    { id: "c", done: false, createdAt: 2 },
  ];
  assert.deepEqual(inOrder(items).map((i) => i.id), ["c", "b", "a"]);
});
