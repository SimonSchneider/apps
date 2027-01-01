import assert from "node:assert/strict";
import { test } from "node:test";
import { schema } from "../../../tests/server/app-ts/schema.ts";
import { define, ref, text } from "../define.ts";
import * as generated from "./schema.gen.ts";

test("declaring types gives what the Go server generates", () => {
  const { declared: _, ...rest } = schema;
  assert.deepEqual(rest, { ...generated });
});

test("types that can't work are refused", () => {
  assert.throws(() => define({ book: { fields: { id: text() } } }), /reserved/);
  assert.throws(() => define({ book: { fields: { name: text(10, { from: "title" }) } } }), /isn't there/);
  assert.throws(() => define({ line: { partOf: "book", fields: { book: text() } } }), /isn't a reference/);
  define({ line: { partOf: "book", fields: { book: ref() } } });
});
