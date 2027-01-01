import assert from "node:assert/strict";
import { test } from "node:test";
import { define, ref, text } from "../define.ts";

test("types that can't work are refused", () => {
  assert.throws(() => define({ book: { fields: { id: text() } } }), /reserved/);
  assert.throws(() => define({ book: { fields: { name: text(10, { from: "title" }) } } }), /isn't there/);
  assert.throws(() => define({ line: { partOf: "book", fields: { book: text() } } }), /isn't a reference/);
  define({ line: { partOf: "book", fields: { book: ref() } } });
});
