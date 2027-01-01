import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dayAt, near, today } from "../src/days.ts";
import { describe, nextDue, type LastDone, type Schedule } from "../src/due.ts";
import { describeInterval, formatInterval, parseInterval } from "../src/interval.ts";
import { defaults } from "../src/schema.ts";

interface Case {
  about: string;
  chore: Partial<Schedule>;
  last?: Partial<LastDone>;
  count?: number;
  due: string | null;
}
const cases: Case[] = JSON.parse(readFileSync(new URL("../../testdata/due.json", import.meta.url), "utf8"));

for (const c of cases) {
  test(`due: ${c.about}`, () => {
    const last = c.last && { ...defaults.done, ...c.last };
    assert.equal(nextDue({ ...defaults.chore, ...c.chore }, last, c.count ?? 0) ?? null, c.due);
  });
}

test("intervals as people type them", () => {
  for (const [text, days] of [["2w4d", 18], ["1w", 7], ["10d", 10], ["9d", 9], [" 2W 4D ", 18], ["1y1m", 395], ["5", 5]] as const) assert.equal(parseInterval(text), days, text);
  for (const text of ["", "0d", "w", "2x", "-1d", "2w4", "999y"]) assert.equal(parseInterval(text), undefined, text);
  assert.equal(formatInterval(18), "2w4d");
  assert.equal(formatInterval(90), "3m");
  assert.equal(describeInterval(18), "Every 2 weeks and 4 days, so 18 days");
  assert.equal(describeInterval(7), "Every week");
  assert.equal(describeInterval(14), "Every 2 weeks");
  assert.equal(describeInterval(3), "Every 3 days");
  assert.equal(describeInterval(30), "Every month, so 30 days");
});

test("in words", () => {
  assert.equal(describe({ repeat: "on", interval: null, on: "week 1 4 7" }), "Every Monday, Thursday and Sunday");
  assert.equal(describe({ repeat: "on", interval: null, on: "year 12-24" }), "Every year on 24 December");
  assert.equal(near("2026-12-31", "2026-12-30"), "Tomorrow");
  assert.equal(near("2027-01-02", "2026-12-30"), "Saturday");
  assert.equal(near("2027-01-20", "2026-12-30"), "20 January 2027");
  assert.equal(today(new Date(2026, 11, 31, 0, 30)), "2026-12-31");
  // The day that it was here, late at night too, and the year only if it's another one.
  assert.equal(dayAt(new Date(2027, 0, 8, 23, 30).getTime(), "2027-03-01"), "8 January");
  assert.equal(dayAt(new Date(2026, 11, 31, 0, 30).getTime(), "2027-03-01"), "31 December 2026");
});
