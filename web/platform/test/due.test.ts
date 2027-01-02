import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { add, addMonths, between, formatDay, today, toNumber, weekday } from "../days.ts";
import { dueBefore, moveTo, nextDue, reschedules, staysMoved, type LastDone, type Schedule } from "../due.ts";

interface Case {
  about: string;
  schedule: Partial<Schedule>;
  last?: Partial<LastDone>;
  count?: number;
  due: string | null;
}
const cases: Case[] = JSON.parse(readFileSync(new URL("testdata/due.json", import.meta.url), "utf8"));

const usual: Schedule = { repeat: "", interval: null, on: "", date: "", createdOn: "", times: null, movedTo: "", movedFrom: "" };

for (const c of cases) {
  test(`due: ${c.about}`, () => {
    const last = c.last && { day: "", due: "", ...c.last };
    assert.equal(nextDue({ ...usual, ...c.schedule }, last, c.count ?? 0) ?? null, c.due);
  });
}

test("a move lasts until it's done", () => {
  const weekly: Schedule = { ...usual, repeat: "days", interval: 7, createdOn: "2026-12-01" };
  const last = { day: "2026-12-02", due: "2026-12-01" };
  const moved = { ...weekly, ...moveTo("2026-12-12", last) };
  assert.equal(nextDue(moved, last, 1), "2026-12-12");
  assert.equal(dueBefore(moved, last, 1), "2026-12-09");
  assert.equal(dueBefore(weekly, last, 1), undefined);
  const again = { day: "2026-12-12", due: "2026-12-09" };
  assert.equal(nextDue(moved, again, 2), "2026-12-19");
  assert.equal(dueBefore(moved, again, 2), undefined);
  // Done a second time on the day after which it was moved.
  assert.equal(staysMoved(moved, last, "2026-12-02"), true);
  assert.equal(staysMoved(moved, last, "2026-12-03"), false);
  assert.equal(staysMoved(weekly, last, "2026-12-02"), false);
});

test("what's about when to do it", () => {
  assert.equal(reschedules({ interval: 3 }), true);
  assert.equal(reschedules({ times: 3 }), false);
});

test("days are the same everywhere", () => {
  assert.equal(today(new Date(2026, 11, 31, 0, 30)), "2026-12-31");
  assert.equal(add("2026-12-31", 1), "2027-01-01");
  assert.equal(add("soon", 1), "soon");
  assert.equal(between("2026-12-31", "2027-01-02"), 2);
  assert.equal(weekday("2027-01-03"), 7);
  assert.ok(Number.isNaN(toNumber("2026-1-1")));
  assert.equal(addMonths("2026-11-30", 3), "2027-02-28");
  assert.equal(addMonths("2026-01-31", 24), "2028-01-31");
  assert.equal(addMonths("soon", 1), "soon");
  assert.equal(formatDay("2026-12-24", "sv-SE", { day: "numeric", month: "long" }), "24 december");
  assert.equal(formatDay("soon", "sv-SE", { day: "numeric" }), "soon");
});
