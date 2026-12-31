// The time line of the Future: Events and Special Dates together by day, what
// is ahead and what was, and the strip that places what is ahead along a line.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "platform/sync/store.ts";
import { dayOf } from "../src/calc/day.ts";
import { byYear, momentsOf, stripOf, timelineOf } from "../src/screens/future/timeline.ts";
import { bookOf, cases, pefiId } from "./calc-cases-read.ts";

const event = (id: string, name: string, date: string, unplanned = false) => ({ id, name, date, unplanned }) as Row<"event">;
const special = (id: string, name: string, date: string) => ({ id, name, date, color: "" }) as Row<"specialDate">;

const book = {
  event: [event("e3", "Retire", "2045-06-01"), event("e1", "Apartment", "2028-03-01"), event("e2", "Move abroad", "2029-01-01", true), event("e0", "Wedding", "2024-08-17"), event("e4", "Undated", "")],
  specialDate: [special("d1", "Loan is paid", "2028-03-01"), special("d2", "Today", "2026-12-31"), special("d0", "Graduation", "2019-06-05")],
};
const TODAY = dayOf("2026-12-31");
const names = (moments: readonly { name: string }[]) => moments.map((m) => m.name);

test("Events and Special Dates are one time line, from today on and before it", () => {
  // Oldest first. One without a date is on day 0, where pefigo places it.
  assert.deepEqual(names(momentsOf(book)), ["Undated", "Graduation", "Wedding", "Today", "Apartment", "Loan is paid", "Move abroad", "Retire"]);
  const line = timelineOf(book, TODAY);
  // Today is ahead. On one day the Event is before the Special Date.
  assert.deepEqual(names(line.ahead), ["Today", "Apartment", "Loan is paid", "Move abroad", "Retire"]);
  // What was, latest first.
  assert.deepEqual(names(line.earlier), ["Wedding", "Graduation", "Undated"]);
  assert.deepEqual(
    line.ahead.map((m) => m.kind),
    ["date", "event", "date", "event", "event"],
  );
  assert.equal(line.ahead[1]!.event!.id, "e1");
  assert.equal(line.ahead[2]!.special!.id, "d1");
  assert.equal(line.earlier[2]!.date, "");
  assert.equal(line.earlier[2]!.day, 0);
  // Of several on one day with one name, the ID decides, so that the order holds still.
  const twins = momentsOf({ event: [event("b", "Same", "2030-01-01"), event("a", "Same", "2030-01-01")], specialDate: [] });
  assert.deepEqual(
    twins.map((m) => m.id),
    ["a", "b"],
  );
  assert.deepEqual(timelineOf({ event: [], specialDate: [] }, TODAY), { ahead: [], earlier: [] });
});

test("what is ahead is under the year it is in", () => {
  const line = timelineOf(book, TODAY);
  assert.deepEqual(
    byYear(line.ahead).map((y) => [y.year, names(y.moments)]),
    [
      [2026, ["Today"]],
      [2028, ["Apartment", "Loan is paid"]],
      [2029, ["Move abroad"]],
      [2045, ["Retire"]],
    ],
  );
  assert.deepEqual(
    byYear(line.earlier).map((y) => y.year),
    [2024, 2019, 1970],
  );
  assert.deepEqual(byYear([]), []);
});

test("the strip runs from today to a little after the last thing ahead, with at most six years named", () => {
  const line = timelineOf(book, TODAY);
  const strip = stripOf(line.ahead, TODAY)!;
  assert.equal(strip.from, TODAY);
  const span = dayOf("2045-06-01") - TODAY;
  assert.equal(strip.to, TODAY + Math.ceil(span * 1.04));
  // Everything is on the line, in its order, and the first is today at its start.
  assert.deepEqual(names(strip.marks.map((m) => m.moment)), names(line.ahead));
  assert.equal(strip.marks[0]!.at, 0);
  for (const [i, mark] of strip.marks.entries()) {
    assert.ok(mark.at >= 0 && mark.at <= 1, mark.moment.name);
    if (i > 0) assert.ok(mark.at >= strip.marks[i - 1]!.at);
  }
  assert.ok(Math.abs(strip.marks.at(-1)!.at - 1 / 1.04) < 0.001);
  // 2027 to 2046 is twenty years: every fifth is named, but for 2030, which is so near the start that "Today" would stand over it on a phone.
  assert.deepEqual(
    strip.ticks.map((t) => t.year),
    [2035, 2040, 2045],
  );
  for (const tick of strip.ticks) assert.ok(Math.abs(tick.at - (dayOf(`${tick.year}-01-01`) - TODAY) / (strip.to - TODAY)) < 1e-12);

  // One thing a month ahead: the line is a year long all the same. The year that starts tomorrow isn't named, where "Today" stands.
  const soon = timelineOf({ event: [event("e", "Soon", "2027-01-31")], specialDate: [] }, TODAY).ahead;
  const short = stripOf(soon, TODAY)!;
  assert.equal(short.to - short.from, Math.ceil(365 * 1.04));
  assert.deepEqual(
    short.ticks.map((t) => t.year),
    [2028],
  );
  assert.ok(short.marks[0]!.at > 0.08 && short.marks[0]!.at < 0.09);

  // Eighty years ahead: every twentieth year, from the first that is clear of "Today".
  const far = timelineOf({ event: [event("e", "Far", "2106-12-31")], specialDate: [] }, TODAY).ahead;
  const long = stripOf(far, TODAY)!;
  assert.deepEqual(
    long.ticks.map((t) => t.year),
    [2060, 2080, 2100],
  );
  assert.ok(long.ticks.length <= 6);
  assert.equal(stripOf([], TODAY), undefined);
});

test("the time line has every Event pefigo lists, planned or not, in every reference case", () => {
  let [count, events] = [0, 0];
  for (const c of cases()) {
    const recorded = c.expect["baseline"] as { events?: { id: string; date: string }[]; left_out_events?: { id: string; date: string }[] } | undefined;
    if (!recorded) continue;
    const listed = [...(recorded.events ?? []), ...(recorded.left_out_events ?? [])];
    if (listed.length === 0) continue;
    count++;
    const book = bookOf(c);
    const line = timelineOf(book, dayOf(c.today));
    const shown = new Map([...line.ahead, ...line.earlier].filter((m) => m.kind === "event").map((m) => [m.id, m]));
    assert.equal(shown.size, listed.length, c.name);
    for (const e of listed) {
      const moment = shown.get(pefiId(e.id));
      assert.ok(moment, `${c.name}: ${e.id}`);
      assert.equal(moment.date, e.date, `${c.name}: ${e.id}`);
      // Whether it is planned is as the Baseline has it.
      assert.equal(moment.event!.unplanned, (recorded.left_out_events ?? []).includes(e), `${c.name}: ${e.id}`);
      events++;
    }
    const ahead = line.ahead.filter((m) => m.kind === "event");
    assert.deepEqual(
      ahead.map((m) => m.day),
      [...ahead.map((m) => m.day)].sort((a, b) => a - b),
      c.name,
    );
    for (const m of line.ahead) assert.ok(m.day >= dayOf(c.today));
    for (const m of line.earlier) assert.ok(m.day < dayOf(c.today));
  }
  assert.ok(count > 50, `${count} cases`);
  console.log(`${count} cases with Events, ${events} Events compared`);
});
