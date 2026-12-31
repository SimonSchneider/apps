import assert from "node:assert/strict";
import { dateOf, dayOf, parseDate, parts } from "../src/calc/day.ts";
import { answerOrError, keys, vectors } from "./calc-vectors.ts";

const file = vectors("dates");

file.section("days", (vector) => {
  const v = keys<{ days: number; date: string; year: number; month: number; day: number }>(vector, ["days", "date", "year", "month", "day"]);
  assert.equal(dateOf(v.days), v.date);
  assert.deepEqual(parts(v.days), { year: v.year, month: v.month, day: v.day });
  assert.equal(parseDate(v.date), v.days);
  assert.equal(dayOf(v.date), v.days);
});

file.section("parse", (vector) => {
  const v = keys<{ in: string; days?: number; error?: string }>(vector, ["in"], ["days", "error"]);
  answerOrError(
    v,
    ["days"],
    () => parseDate(v.in),
    (days) => assert.equal(days, v.days),
  );
});

file.done();
