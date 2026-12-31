import assert from "node:assert/strict";
import { formatWithThousands } from "../src/calc/shown.ts";
import { optional, parseHumanNumber } from "../src/calc/whole.ts";
import { keys, num, same, vectors } from "./calc-vectors.ts";

const file = vectors("human_numbers");

const parseSamples = optional(parseHumanNumber);

file.section("parse_samples", (vector) => {
  const v = keys<{ in: string; given: boolean; value?: number; error?: string }>(vector, ["in", "given"], ["value", "error"]);
  if (v.error !== undefined) {
    assert.ok(!v.given && v.value === undefined);
    assert.throws(() => parseSamples(v.in), Error);
  } else if (!v.given) {
    assert.equal(v.value, undefined);
    assert.equal(parseSamples(v.in), undefined);
  } else {
    // A number beyond 2^53 is the nearest number here, as JSON.parse reads the vector's too.
    const samples = parseSamples(v.in);
    assert.ok(samples !== undefined, "not given");
    same(samples, v.value);
  }
});

file.section("format_with_thousands", (vector) => {
  const v = keys<{ value: unknown; text: string }>(vector, ["value", "text"]);
  assert.equal(formatWithThousands(num(v.value)), v.text);
});

file.done();
