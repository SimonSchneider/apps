// The date pattern picker: which choice a stored pattern is, the pattern of a
// choice, and the next dates a pattern gives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { validPattern } from "../src/calc/pattern.ts";
import { daySaid, listed, monthsOf, nextDates, onceDate, readPattern, readTyped, switchTo, writePattern, type Choice } from "../src/ui/fields/pattern.ts";
import { inSentence, recurrenceSaid } from "../src/ui/fields/said.ts";
import { nth } from "../src/ui/format.ts";

const read: [string, Choice][] = [
  ["*-*-*", { kind: "daily" }],
  ["*-*-25", { kind: "monthly", day: 25 }],
  ["*-*-05", { kind: "monthly", day: 5 }],
  ["*-*-5", { kind: "monthly", day: 5 }],
  ["*-*-31", { kind: "monthly", day: 31 }],
  ["*-*/3-25", { kind: "everyN", n: 3, day: 25 }],
  ["*-*/6-01", { kind: "everyN", n: 6, day: 1 }],
  ["*-*/12-15", { kind: "everyN", n: 12, day: 15 }],
  ["*-01-01", { kind: "yearly", month: 1, day: 1 }],
  ["*-12-24", { kind: "yearly", month: 12, day: 24 }],
  ["*-2-29", { kind: "yearly", month: 2, day: 29 }],
  ["2028-03-01", { kind: "once", date: "2028-03-01" }],
  ["2028-3-1", { kind: "once", date: "2028-03-01" }],
  ["2028-02-29", { kind: "once", date: "2028-02-29" }],
  // The last day of a month, whichever it is.
  ["*-*-last", { kind: "monthly", day: "last" }],
  ["*-*/3-last", { kind: "everyN", n: 3, day: "last" }],
  ["*-02-last", { kind: "yearly", month: 2, day: "last" }],
  ["*-2-last", { kind: "yearly", month: 2, day: "last" }],
];

test("a stored pattern is read back into its choice", () => {
  for (const [pattern, choice] of read) assert.deepEqual(readPattern(pattern), choice, pattern);
});

test("what fits no choice is typed, and keeps its text", () => {
  const typed = [
    "*-*-32", // no such day
    "*-*-0",
    "*-*-005", // matches nothing in pefigo, so it isn't the 5th
    "*-13-01",
    "*-*/1-01", // every month, written another way
    "*-*/13-01",
    "*-*/0-01",
    "*-*-*/2", // every other day
    "*/2-01-01", // every other year
    "2026-*-01", // every month of one year
    "2027-02-30", // a date that isn't one
    "2027-02-last", // the last day of one month of one year
    "*-*-Last",
    "*-last-01",
    "27-03-01",
    "",
    "monthly",
    "*-*",
    "*-*-25-1",
  ];
  for (const pattern of typed) assert.deepEqual(readPattern(pattern), { kind: "typed", pattern }, pattern);
});

test("a choice writes a pattern that pefigo takes, and reads back as itself", () => {
  const choices: Choice[] = [
    { kind: "daily" },
    { kind: "monthly", day: 5 },
    { kind: "monthly", day: 31 },
    { kind: "everyN", n: 3, day: 25 },
    { kind: "yearly", month: 2, day: 29 },
    { kind: "once", date: "2028-03-01" },
    { kind: "typed", pattern: "*/2-01-01" },
  ];
  assert.deepEqual(choices.map(writePattern), ["*-*-*", "*-*-05", "*-*-31", "*-*/3-25", "*-02-29", "2028-03-01", "*/2-01-01"]);
  for (const choice of choices) {
    assert.ok(validPattern(writePattern(choice)));
    assert.deepEqual(readPattern(writePattern(choice)), choice);
  }
});

test("the last day of the month is a choice of its own, which nobody has to type", () => {
  // pefigo has no such pattern: it is pefi's own.
  const choices: Choice[] = [
    { kind: "monthly", day: "last" },
    { kind: "everyN", n: 6, day: "last" },
    { kind: "yearly", month: 2, day: "last" },
  ];
  assert.deepEqual(choices.map(writePattern), ["*-*-last", "*-*/6-last", "*-02-last"]);
  for (const choice of choices) {
    assert.ok(validPattern(writePattern(choice)));
    assert.deepEqual(readPattern(writePattern(choice)), choice);
  }
  const today = dayOf("2026-12-31");
  // Every month has one, a leap year's February too.
  assert.deepEqual(nextDates("*-*-last", today, 4), ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.deepEqual(nextDates("*-02-last", today), ["2027-02-28", "2028-02-29", "2029-02-28"]);
  assert.deepEqual(nextDates("*-*/6-last", today), ["2026-12-31", "2027-06-30", "2027-12-31"]);
  // Picking another kind keeps it, and a date has no last day.
  assert.deepEqual(switchTo("everyN", { kind: "monthly", day: "last" }, today), { kind: "everyN", n: 3, day: "last" });
  assert.deepEqual(switchTo("yearly", { kind: "monthly", day: "last" }, today), { kind: "yearly", month: 12, day: "last" });
  assert.deepEqual(switchTo("monthly", { kind: "yearly", month: 2, day: "last" }, today), { kind: "monthly", day: "last" });
  assert.deepEqual(switchTo("once", { kind: "monthly", day: "last" }, today), { kind: "once", date: "2026-12-31" });
  assert.deepEqual(switchTo("typed", { kind: "monthly", day: "last" }, today), { kind: "typed", pattern: "*-*-last" });
  // Typed out, it is taken too.
  assert.equal(readTyped("*-*-last"), "*-*-last");
  assert.throws(() => readTyped("*-last-01"), /year-month-day/);
  assert.equal(daySaid("last"), "the last day");
  assert.equal(daySaid(22), "the 22nd");
});

test("the next three dates, from today on and today included", () => {
  const today = dayOf("2026-12-31");
  assert.deepEqual(nextDates("*-*-25", today), ["2027-01-25", "2027-02-25", "2027-03-25"]);
  assert.deepEqual(nextDates("*-*-31", today), ["2026-12-31", "2027-01-31", "2027-03-31"]); // February has none
  assert.deepEqual(nextDates("*-*/3-25", today), ["2027-03-25", "2027-06-25", "2027-09-25"]);
  assert.deepEqual(nextDates("*-01-01", today), ["2027-01-01", "2028-01-01", "2029-01-01"]);
  assert.deepEqual(nextDates("*-02-29", today), ["2028-02-29", "2032-02-29", "2036-02-29"]);
  assert.deepEqual(nextDates("*-*-*", today), ["2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(nextDates("2028-03-01", today), ["2028-03-01"]);
  assert.deepEqual(nextDates("2020-03-01", today), []); // it has passed
  assert.deepEqual(nextDates("*-02-30", today), []);
  assert.deepEqual(nextDates("*-*-32", today), []);
  assert.deepEqual(nextDates("nonsense", today), []);
  assert.deepEqual(nextDates("", today), []);
  assert.deepEqual(nextDates("*-*-25", today, 1), ["2027-01-25"]);
});

test("picking another kind keeps the day and the month where there are any", () => {
  const today = dayOf("2026-12-31");
  assert.deepEqual(switchTo("everyN", { kind: "monthly", day: 25 }, today), { kind: "everyN", n: 3, day: 25 });
  assert.deepEqual(switchTo("yearly", { kind: "monthly", day: 25 }, today), { kind: "yearly", month: 12, day: 25 });
  assert.deepEqual(switchTo("monthly", { kind: "yearly", month: 3, day: 7 }, today), { kind: "monthly", day: 7 });
  assert.deepEqual(switchTo("monthly", { kind: "once", date: "2028-03-07" }, today), { kind: "monthly", day: 7 });
  assert.deepEqual(switchTo("yearly", { kind: "once", date: "2028-03-07" }, today), { kind: "yearly", month: 3, day: 7 });
  assert.deepEqual(switchTo("monthly", { kind: "daily" }, today), { kind: "monthly", day: 31 });
  assert.deepEqual(switchTo("once", { kind: "monthly", day: 25 }, today), { kind: "once", date: "2026-12-31" });
  // Once in an Event has no date of its own.
  assert.deepEqual(switchTo("monthly", { kind: "once", date: "" }, today), { kind: "monthly", day: 31 });
  assert.deepEqual(switchTo("typed", { kind: "monthly", day: 25 }, today), { kind: "typed", pattern: "*-*-25" });
  assert.deepEqual(switchTo("daily", { kind: "typed", pattern: "x" }, today), { kind: "daily" });
});

test("every few months says which months", () => {
  assert.deepEqual(monthsOf(3), ["March", "June", "September", "December"]);
  assert.deepEqual(monthsOf(6), ["June", "December"]);
  assert.deepEqual(monthsOf(12), ["December"]);
  assert.equal(listed(monthsOf(3)), "March, June, September and December");
  assert.equal(listed(monthsOf(6)), "June and December");
  assert.equal(listed(monthsOf(12)), "December");
});

test("a typed pattern has to be one that pefigo takes", () => {
  assert.equal(readTyped(" *-*/2-15 "), "*-*/2-15");
  assert.equal(readTyped("*-*-32"), "*-*-32"); // valid, though it matches no day
  assert.throws(() => readTyped("*-*"), /year-month-day/);
  assert.throws(() => readTyped("monthly"), /year-month-day/);
  assert.throws(() => readTyped(""), /year-month-day/);
});

test("a pattern that may be left out is never while it is empty", () => {
  assert.deepEqual(readPattern("", true), { kind: "never" });
  // Without that, the empty text is a pattern that was typed and isn't one.
  assert.deepEqual(readPattern(""), { kind: "typed", pattern: "" });
  // Anything else is read as always.
  assert.deepEqual(readPattern("*-12-31", true), { kind: "yearly", month: 12, day: 31 });
  assert.equal(writePattern({ kind: "never" }), "");
  assert.equal(validPattern(writePattern({ kind: "never" })), false);
  assert.deepEqual(nextDates(writePattern({ kind: "never" }), dayOf("2026-12-31")), []);
  // From never, another kind starts from today, and never forgets what was.
  const today = dayOf("2026-12-31");
  assert.deepEqual(switchTo("yearly", { kind: "never" }, today), { kind: "yearly", month: 12, day: 31 });
  assert.deepEqual(switchTo("monthly", { kind: "never" }, today), { kind: "monthly", day: 31 });
  assert.deepEqual(switchTo("never", { kind: "monthly", day: 25 }, today), { kind: "never" });
});

test("a pattern that the picker has no choice for is said in words too, and as it is written only when they don't fit", () => {
  // The days that 7 divides, which is what the pattern gives.
  assert.equal(recurrenceSaid("*-*-*/7"), "Every month on the 7th, 14th, 21st and 28th");
  assert.deepEqual(nextDates("*-*-*/7", dayOf("2027-01-01"), 5), ["2027-01-07", "2027-01-14", "2027-01-21", "2027-01-28", "2027-02-07"]);
  assert.equal(recurrenceSaid("*-*-*/15"), "Every month on the 15th and 30th");
  assert.equal(recurrenceSaid("*-*-*/16"), "Every month on the 16th");
  assert.equal(recurrenceSaid("*-*-*/2"), "Every month on every 2nd day (the 2nd, 4th, 6th and so on)");
  assert.equal(recurrenceSaid("*-*/3-*/10"), "Every 3rd month on the 10th, 20th and 30th");
  assert.equal(recurrenceSaid("*-06-*/10"), "Every year on the 10th, 20th and 30th of June");
  // Every day of some months, and of a year.
  assert.equal(recurrenceSaid("*-06-*"), "Every day in June");
  assert.equal(recurrenceSaid("*-*/3-*"), "Every day in March, June, September and December");
  assert.equal(recurrenceSaid("*-*/2-*"), "Every day of every 2nd month");
  assert.equal(recurrenceSaid("2027-*-*"), "Every day of 2027");
  assert.equal(recurrenceSaid("2027-06-*"), "Every day in June 2027");
  assert.deepEqual(nextDates("2027-06-*", dayOf("2027-01-01"), 2), ["2027-06-01", "2027-06-02"]);
  // One year, and the years that a number divides.
  assert.equal(recurrenceSaid("2027-*-25"), "Every month of 2027 on the 25th");
  assert.equal(recurrenceSaid("2027-*/3-last"), "Every 3rd month of 2027 on the last day");
  assert.equal(recurrenceSaid("2027-06-*/10"), "On the 10th, 20th and 30th of June 2027");
  assert.equal(recurrenceSaid("*/2-01-01"), "Every 2nd year on 1 January");
  assert.equal(recurrenceSaid("*/4-*-*"), "Every day, in every 4th year");
  assert.deepEqual(nextDates("*/2-01-01", dayOf("2027-01-01"), 2), ["2028-01-01", "2030-01-01"]);
  // Every 1st is every one, and every 7th month is July alone.
  assert.equal(recurrenceSaid("*-*/1-*/7"), "Every month on the 7th, 14th, 21st and 28th");
  assert.equal(recurrenceSaid("*-*/7-*"), "Every day in July");
  assert.equal(inSentence(recurrenceSaid("*-*-*/7")), "every month on the 7th, 14th, 21st and 28th");
  // What gives no day, or isn't written as the words expect, stays as it is written.
  assert.equal(recurrenceSaid("*-*-*/40"), "On the days of *-*-*/40");
  assert.equal(recurrenceSaid("*-13-*"), "On the days of *-13-*");
  assert.equal(recurrenceSaid("27-*-25"), "On the days of 27-*-25");
  assert.equal(recurrenceSaid("2027-02-30"), "On the days of 2027-02-30");
});

test("a recurrence is said in the same words by every list", () => {
  const plain = (text: string): string => text.replaceAll("\u00a0", " ");
  assert.equal(recurrenceSaid("*-*-25"), "Every month on the 25th");
  assert.equal(recurrenceSaid("*-*-01"), "Every month on the 1st");
  assert.equal(recurrenceSaid("*-*-22"), "Every month on the 22nd");
  assert.equal(recurrenceSaid("*-*-11"), "Every month on the 11th");
  assert.equal(recurrenceSaid("*-01-01"), "Every year on 1 January");
  assert.equal(recurrenceSaid("*-*/3-15"), "Every 3rd month on the 15th");
  // Every 12th month is December alone.
  assert.equal(recurrenceSaid("*-*/12-24"), "Every year on 24 December");
  assert.equal(recurrenceSaid("*-*-*"), "Every day");
  assert.equal(recurrenceSaid("*-*-last"), "Every month on the last day");
  assert.equal(recurrenceSaid("*-*/3-last"), "Every 3rd month on the last day");
  assert.equal(recurrenceSaid("*-02-last"), "Every year on the last day of February");
  assert.equal(recurrenceSaid("*-*/12-last"), "Every year on the last day of December");
  assert.equal(recurrenceSaid("2027-02-last"), "On the last day of February 2027");
  assert.equal(inSentence(recurrenceSaid("*-*-last")), "every month on the last day");
  assert.equal(plain(recurrenceSaid("2028-03-01")), "Once, on 1 Mar 2028");
  assert.equal(recurrenceSaid(""), "Never");
  assert.equal(recurrenceSaid("*/2-*-15"), "Every month on the 15th, in every 2nd year");
  assert.equal(recurrenceSaid("soon"), "soon, which isn’t a date pattern");
  // In an Event, once is days after the Event's date.
  assert.equal(plain(recurrenceSaid("", 10, { date: "2027-03-01" })), "Once, on 11 Mar 2027");
  assert.equal(recurrenceSaid("", 10, { date: "" }), "Once");
  assert.equal(recurrenceSaid("", null, { date: "2027-03-01" }), "Never");
  assert.equal(recurrenceSaid("*-*-25", null, { date: "2027-03-01" }), "Every month on the 25th");
  assert.equal(onceDate("2028-03-01", null, undefined), "2028-03-01");
  assert.equal(onceDate("", 10, { date: "2027-03-01" }), "2027-03-11");
  assert.equal(onceDate("*-*-25", null, undefined), undefined);
  assert.equal(inSentence("Every month on the 25th"), "every month on the 25th");
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31, 111].map(nth), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st", "111th"]);
});
