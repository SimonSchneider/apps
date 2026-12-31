// A date pattern as the picker shows it: one of a few choices that people
// think in, or the pattern typed out. Reading and matching patterns is
// calc/pattern.ts: this only says which choice a stored pattern is, writes the
// pattern of a choice, and finds the next days a pattern gives.
import { dateOf, dayOf, fromParts, parts, type Day } from "../../calc/day.ts";
import { LAST_DAY, compile, validPattern } from "../../calc/pattern.ts";
import { monthName, nth } from "../format.ts";

/** A day of a month as people choose it: its number, or the last one, whichever number that is. */
export type MonthDay = number | typeof LAST_DAY;

export type Choice =
  /** On no day, where a pattern may be left out: it is stored as "". */
  | { kind: "never" }
  | { kind: "daily" }
  /** On a day of every month. */
  | { kind: "monthly"; day: MonthDay }
  /** On a day of every month whose number n divides: with 3, in March, June, September and December. */
  | { kind: "everyN"; n: number; day: MonthDay }
  /** On a date of every year. */
  | { kind: "yearly"; month: number; day: MonthDay }
  /** On one date, YYYY-MM-DD. */
  | { kind: "once"; date: string }
  /** Anything else, as it was typed. */
  | { kind: "typed"; pattern: string };

export type ChoiceKind = Choice["kind"];

/** A number of one or two digits within a range, as a part of a pattern has it: 5 or 05. */
function number(part: string, min: number, max: number): number | undefined {
  if (!/^[0-9]{1,2}$/.test(part)) return undefined;
  const n = Number(part);
  return n >= min && n <= max ? n : undefined;
}

/** The choice that a stored pattern is. One that fits none of them is typed. Where the pattern may be left out, the empty one is never. */
export function readPattern(pattern: string, optional = false): Choice {
  if (optional && pattern === "") return { kind: "never" };
  const typed: Choice = { kind: "typed", pattern };
  const split = pattern.split("-");
  if (split.length !== 3) return typed;
  const [y, m, d] = split as [string, string, string];
  if (y === "*" && m === "*" && d === "*") return { kind: "daily" };
  const day: MonthDay | undefined = d === LAST_DAY ? LAST_DAY : number(d, 1, 31);
  if (day === undefined) return typed;
  if (y === "*") {
    if (m === "*") return { kind: "monthly", day };
    if (m.startsWith("*/")) {
      const n = number(m.slice(2), 2, 12);
      return n === undefined ? typed : { kind: "everyN", n, day };
    }
    const month = number(m, 1, 12);
    return month === undefined ? typed : { kind: "yearly", month, day };
  }
  // One date, if there is such a day. The last day of one month of one year stays as it was typed.
  const month = number(m, 1, 12);
  if (!/^[0-9]{4}$/.test(y) || month === undefined || day === LAST_DAY) return typed;
  const found = parts(fromParts(Number(y), month, day));
  if (found.year !== Number(y) || found.month !== month || found.day !== day) return typed;
  return { kind: "once", date: `${y}-${two(month)}-${two(day)}` };
}

const two = (n: number): string => String(n).padStart(2, "0");

/** A day as a pattern has it: 05, or last. */
const dayPart = (day: MonthDay): string => (day === LAST_DAY ? LAST_DAY : two(day));

/** A day in words: "the 25th", "the last day". */
export const daySaid = (day: MonthDay): string => (day === LAST_DAY ? "the last day" : `the ${nth(day)}`);

/** The pattern of a choice, as it is stored. */
export function writePattern(choice: Choice): string {
  switch (choice.kind) {
    case "never":
      return "";
    case "daily":
      return "*-*-*";
    case "monthly":
      return `*-*-${dayPart(choice.day)}`;
    case "everyN":
      return `*-*/${choice.n}-${dayPart(choice.day)}`;
    case "yearly":
      return `*-${two(choice.month)}-${dayPart(choice.day)}`;
    case "once":
      return choice.date;
    case "typed":
      return choice.pattern;
  }
}

/**
 * The choice to start from when another kind is picked: it keeps the day and
 * the month of the one before where it has them, and else takes them from today.
 */
export function switchTo(kind: ChoiceKind, from: Choice, today: Day): Choice {
  const now = parts(today);
  const one = from.kind === "once" && from.date !== "" ? from.date : undefined;
  const day: MonthDay = "day" in from ? from.day : one ? Number(one.slice(8, 10)) : now.day;
  const month = from.kind === "yearly" ? from.month : one ? Number(one.slice(5, 7)) : now.month;
  switch (kind) {
    case "never":
    case "daily":
      return { kind };
    case "monthly":
      return { kind, day };
    case "everyN":
      return { kind, n: from.kind === "everyN" ? from.n : 3, day };
    case "yearly":
      return { kind, month, day };
    case "once":
      return { kind, date: one ?? dateOf(today) };
    case "typed":
      return { kind, pattern: writePattern(from) };
  }
}

/**
 * The next days a pattern gives, from a day on and that day included, as
 * dates. Fewer than asked for if it gives no more within a hundred years, and
 * none for what isn't a pattern.
 */
export function nextDates(pattern: string, from: Day, count = 3): string[] {
  if (!validPattern(pattern)) return [];
  const matches = compile(pattern);
  const found: string[] = [];
  for (let day = from; day < from + 36_525 && found.length < count; day++) if (matches(day)) found.push(dateOf(day));
  return found;
}

/** The months that every nth month comes to, by name: with 3 they are March, June, September and December. */
export function monthsOf(n: number): string[] {
  const months: string[] = [];
  for (let month = n; month <= 12; month += n) months.push(monthName(month));
  return months;
}

/** "March, June and September" */
export function listed(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** What a pattern has to be to be stored, or why it isn't one. */
export function readTyped(text: string): string {
  const pattern = text.trim();
  if (!validPattern(pattern)) throw new Error("A pattern is year-month-day, each of them a number, * or */n: *-*-25 is the 25th of every month. The day may be last.");
  return pattern;
}

/**
 * The date that something happens once on, for whoever lists it. In an Event
 * that is days after the Event's date, with the recurrence empty.
 */
export function onceDate(recurrence: string, onceOffset: number | null, event: { date: string } | undefined): string | undefined {
  if (event) return recurrence === "" && onceOffset !== null && event.date !== "" ? dateOf(dayOf(event.date) + onceOffset) : undefined;
  const choice = readPattern(recurrence);
  return choice.kind === "once" ? choice.date : undefined;
}
