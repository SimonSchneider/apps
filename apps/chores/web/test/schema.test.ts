import assert from "node:assert/strict";
import { test } from "node:test";
import { schema } from "../src/schema.ts";

// Not for the compiler, as it would declare the same types again.
const generated = await import(new URL("../src/schema.gen.ts", import.meta.url).href);

test("the types are those of the Go server", () => {
  const { declared: _, ...rest } = schema;
  assert.deepEqual(rest, { ...generated });
});
