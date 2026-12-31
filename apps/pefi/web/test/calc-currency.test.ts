import assert from "node:assert/strict";
import { test } from "node:test";
import { convert, currencies, currency, parseRates } from "../src/calc/currency.ts";
import { formatAmount } from "../src/calc/shown.ts";
import { keys, num, same, vectors } from "./calc-vectors.ts";

const file = vectors("currency");

// The known ones come first in the section, in the order the app lists them.
const listed: string[] = [];

file.section("supported", (vector) => {
  const v = keys<{ code: string; name: string; format: string; known: boolean }>(vector, ["code", "name", "format", "known"]);
  const found = currency(v.code);
  assert.equal(found !== undefined, v.known);
  assert.equal(found?.name ?? "", v.name);
  assert.equal(found?.format ?? "", v.format);
  if (v.known) listed.push(v.code);
  assert.deepEqual(listed, currencies.slice(0, listed.length).map((c) => c.code));
});

file.section("convert", (vector) => {
  const v = keys<{ amount: unknown; rate: unknown; result: unknown }>(vector, ["amount", "rate", "result"]);
  same(convert(num(v.amount), num(v.rate)), v.result);
});

file.section("format", (vector) => {
  const v = keys<{ code: string; value: unknown; text: string }>(vector, ["code", "value", "text"]);
  const found = currency(v.code);
  assert.ok(found, "no such currency");
  assert.equal(formatAmount(found, num(v.value)), v.text);
});

file.section("parse_rates_response", (vector) => {
  // An answer without rates is recorded with neither rates nor an error.
  const v = keys<{ in: string; rates?: Record<string, unknown>; error?: string }>(vector, ["in"], ["rates", "error"]);
  if (v.error !== undefined) {
    assert.equal(v.rates, undefined);
    assert.throws(() => parseRates(v.in), Error);
    return;
  }
  const rates = parseRates(v.in);
  const want = v.rates ?? {};
  assert.deepEqual(Object.keys(rates).sort(), Object.keys(want).sort());
  for (const [code, rate] of Object.entries(want)) same(rates[code]!, rate, code);
});

test("all four currencies are listed", () => {
  assert.equal(listed.length, currencies.length);
});

file.done();
