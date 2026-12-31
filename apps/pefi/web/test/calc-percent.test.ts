import assert from "node:assert/strict";
import { formatPercent, parsePercent } from "../src/calc/percent.ts";
import { answerOrError, keys, num, same, vectors } from "./calc-vectors.ts";

const file = vectors("percent");

file.section("parse_percent", (vector) => {
  const v = keys<{ in: string; value?: unknown; error?: string }>(vector, ["in"], ["value", "error"]);
  answerOrError(
    v,
    ["value"],
    () => parsePercent(v.in),
    (value) => same(value, v.value),
  );
});

file.section("format_percent", (vector) => {
  const v = keys<{ fraction: unknown; text: string; back?: unknown; error?: string }>(vector, ["fraction", "text"], ["back", "error"]);
  assert.equal(formatPercent(num(v.fraction)), v.text);
  answerOrError(
    v,
    ["back"],
    () => parsePercent(v.text),
    (back) => same(back, v.back, "back"),
  );
});

file.done();
