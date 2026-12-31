import assert from "node:assert/strict";
import { parseAmount, parseValue } from "../src/calc/amount.ts";
import { encode, mean } from "../src/calc/uncertain.ts";
import { answerOrError, keys, same, vectors } from "./calc-vectors.ts";

const file = vectors("amounts");

file.section("parse_amount", (vector) => {
  const v = keys<{ in: string; value?: unknown; error?: string }>(vector, ["in"], ["value", "error"]);
  answerOrError(
    v,
    ["value"],
    () => parseAmount(v.in),
    (value) => same(value, v.value),
  );
});

file.section("parse_uncertain_value", (vector) => {
  const v = keys<{ in: string; encoded?: string; mean?: unknown; error?: string }>(vector, ["in"], ["encoded", "mean", "error"]);
  answerOrError(
    v,
    ["encoded", "mean"],
    () => parseValue(v.in),
    (value) => {
      assert.equal(encode(value), v.encoded);
      same(mean(value), v.mean, "mean");
    },
  );
});

file.done();
