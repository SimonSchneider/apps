// What each kind of field takes when it is typed, how that is stored, and how
// a stored value is shown in its field again. Nothing here draws: the fields
// are in the files next to this one.
//
// Typing is the Swedish way or the plain one: 1 234,50 and 1234.5 are the
// same. Reading the numbers themselves is calc's (amount.ts, percent.ts,
// whole.ts, duration.ts), so that a typed value is what pefigo would have made
// of it. Every function that reads throws an Error whose message is for the
// person who typed.
import { parseAmount } from "../../calc/amount.ts";
import { dateOf, dayOf, parseDate, type Day } from "../../calc/day.ts";
import { formatDays, parseDays } from "../../calc/duration.ts";
import { formatFloat, parseInt64 } from "../../calc/gonum.ts";
import { formatPercent, parsePercent } from "../../calc/percent.ts";
import { fixed, normal, simpleEncode, uniform, valid, type Value } from "../../calc/uncertain.ts";
import { parseHumanNumber } from "../../calc/whole.ts";

/** Spaces of every kind, which group digits and mean nothing else. */
const SPACES = /[\s\u00a0\u2007\u2009\u202f]/g;

/** What was typed as calc reads it: no spaces, a decimal point, and the signs of a keyboard. */
function plain(text: string): string {
  return text.replace(SPACES, "").replaceAll("\u2212", "-").replaceAll("×", "*").replaceAll("÷", "/").replaceAll(",", ".");
}

/** A stored number the Swedish way, with every decimal it has: 1234.5 is 1 234,5. */
function swedish(number: string): string {
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(number);
  if (!m) return number;
  return m[1]! + m[2]!.replace(/\B(?=(\d{3})+$)/g, " ") + (m[3] ? `,${m[3]}` : "");
}

const SPREAD = /^(normal|uniform|fixed)\((.*)\)$/i;

/** The parts of normal(a; b) as typed: divided by ; with decimal commas, or by , with decimal points. */
function numbersIn(inner: string): string[] {
  return inner.includes(";") ? inner.split(";") : inner.split(",");
}

/** The number in it doesn't break at its space: a narrow column would show 1 on one line and 234,50 on the next. */
const NOT_AN_AMOUNT = "That isn’t an amount. Type a number such as 1\u00a0234,50, or a sum such as 500+23*1,23.";

/** The number of a plain amount or a sum. */
function sum(text: string): number {
  let value: number;
  try {
    value = parseAmount(plain(text));
  } catch (err) {
    const why = (err as Error).message;
    if (why === "division by zero") throw new Error("A sum can’t divide by zero.");
    if (why === "missing closing parenthesis") throw new Error("A parenthesis isn’t closed.");
    throw new Error(NOT_AN_AMOUNT);
  }
  if (!Number.isFinite(value)) throw new Error("That number is too large.");
  return value;
}

/**
 * The value that was typed where it may be uncertain: a number, a sum,
 * normal(mean; spread) or uniform(lowest; highest). `number` reads each number
 * in it.
 */
function typedValue(text: string, number: (text: string) => number): Value {
  const spread = SPREAD.exec(text.replace(SPACES, ""));
  if (!spread) return fixed(number(text));
  const kind = spread[1]!.toLowerCase();
  if (kind === "fixed") return fixed(number(spread[2]!));
  const given = numbersIn(spread[2]!);
  if (given.length !== 2) {
    throw new Error(kind === "normal" ? "Write normal(usual; spread), with a ; between the two numbers." : "Write uniform(lowest; highest), with a ; between the two numbers.");
  }
  const [a, b] = [number(given[0]!), number(given[1]!)];
  const value = kind === "normal" ? normal(a, b) : uniform(a, b);
  if (!valid(value)) throw new Error(kind === "normal" ? "The spread of normal(usual; spread) has to be above zero." : "uniform(lowest; highest) needs the lowest below the highest.");
  return value;
}

/** A stored value that may be uncertain, or undefined for a text that isn't one, as an import can leave behind. */
export function storedValue(stored: string): Value | undefined {
  const text = stored.trim();
  if (text === "") return undefined;
  try {
    return typedValue(text, (n) => {
      const value = Number(n);
      if (n.trim() === "" || !Number.isFinite(value)) throw new Error("not a number");
      return value;
    });
  } catch {
    return undefined;
  }
}

/** A value in the text of its field, with each number as `show` writes it. */
function shownValue(stored: string, show: (number: number) => string): string {
  const value = storedValue(stored);
  if (value?.kind === "fixed") return show(value.value);
  if (value?.kind === "normal") return `normal(${show(value.mean)}; ${show(value.stddev)})`;
  if (value?.kind === "uniform") return `uniform(${show(value.min)}; ${show(value.max)})`;
  return stored;
}

// ---- amounts ----------------------------------------------------------------

/**
 * The longest text of a stored amount or rate that the server takes: `AMOUNT`
 * of schema.ts, which is the longest of every such field. The test
 * fields-stored.test.ts holds it against the schema.
 */
export const LONGEST = 100;

/** A value as it is stored, if its field has room for it. 1e200 is a number, but none that anyone holds, and its 201 digits would be refused. */
function fitting(stored: string, longest: number): string {
  if (stored.length > longest) throw new Error("That number is too long to keep.");
  return stored;
}

/**
 * An amount that may be uncertain, as it is stored: a number as text, or
 * uniform(a,b) or normal(m,sd), exactly as an import writes them. Nothing typed
 * is 0, as in pefigo, or "" where the field may be left empty. It throws for
 * one whose text is longer than its field takes.
 */
export function readAmount(text: string, optional = false, longest = LONGEST): string {
  if (text.replace(SPACES, "") === "") return optional ? "" : "0";
  return fitting(simpleEncode(typedValue(text, sum)), longest);
}

/** A stored amount in the text of its field: 1 234,5 or normal(500 000; 25 000). What can't be read stays as it is. */
export function showAmount(stored: string): string {
  return shownValue(stored, (n) => swedish(formatFloat(n)));
}

/** An amount that is always one number: null where nothing was typed and the field may be left empty, and else 0, as in pefigo. */
export function readNumber(text: string, optional = false): number | null {
  if (text.replace(SPACES, "") === "") return optional ? null : 0;
  if (SPREAD.test(text.replace(SPACES, ""))) throw new Error("This one can’t be uncertain. Type one number.");
  return sum(text);
}

export function showNumber(value: number | null): string {
  return value === null ? "" : swedish(formatFloat(value));
}

// ---- percent ----------------------------------------------------------------

/** The fraction of a percentage as typed: 5,5 is 0.055. */
function fraction(text: string): number {
  let value: number;
  try {
    value = parsePercent(plain(text));
  } catch {
    throw new Error("That isn’t a percentage. Type a number such as 5 or 5,5.");
  }
  return value;
}

/** A percentage as the fraction that is stored: 5,5 is 0.055. Nothing typed is null where the field may be left empty, and else 0, as in pefigo. */
export function readPercent(text: string, optional = false): number | null {
  if (text.replace(SPACES, "") === "") return optional ? null : 0;
  if (SPREAD.test(text.replace(SPACES, ""))) throw new Error("This one can’t be uncertain. Type one number.");
  return fraction(text);
}

export function showPercent(value: number | null): string {
  return value === null ? "" : formatPercent(value).replace(".", ",");
}

/** A percentage that may be uncertain, as the text that is stored: 7 is "0.07", and normal(7; 15) is "normal(0.07,0.15)". It throws for one whose text is longer than its field takes. */
export function readPercentValue(text: string, optional = false, longest = LONGEST): string {
  if (text.replace(SPACES, "") === "") return optional ? "" : "0";
  return fitting(simpleEncode(typedValue(text, fraction)), longest);
}

export function showPercentValue(stored: string): string {
  return shownValue(stored, (n) => formatPercent(n).replace(".", ","));
}

// ---- uncertain values in words ----------------------------------------------

/** What an uncertain value means, in a sentence. Nothing for a value that is one number. */
export function inWords(value: Value | undefined, show: (number: number) => string): string | undefined {
  if (value?.kind === "normal") {
    return `Usually around ${show(value.mean)}: two times out of three between ${show(value.mean - value.stddev)} and ${show(value.mean + value.stddev)}.`;
  }
  if (value?.kind === "uniform") return `Anywhere between ${show(value.min)} and ${show(value.max)}, each as likely as the other.`;
  return undefined;
}

/** The three ways to give a value, for those who don't write normal(…) themselves. */
export type Certainty = "exact" | "about" | "between";

export function certaintyOf(value: Value | undefined): Certainty {
  return value?.kind === "normal" ? "about" : value?.kind === "uniform" ? "between" : "exact";
}

/** What to type for a choice and its two numbers, each as it was typed. */
export function compose(certainty: Certainty, first: string, second: string): string {
  if (certainty === "about") return `normal(${first.trim()}; ${second.trim()})`;
  if (certainty === "between") return `uniform(${first.trim()}; ${second.trim()})`;
  return first.trim();
}

// ---- whole numbers ----------------------------------------------------------

export interface Whole {
  /** Takes 5k and 2m for thousands and millions. */
  human?: boolean | undefined;
  optional?: boolean | undefined;
  min?: number | undefined;
  max?: number | undefined;
}

/** A whole number. Nothing typed is null where the field may be left empty, and else 0, as in pefigo. */
export function readWhole(text: string, how: Whole = {}): number | null {
  const typed = text.replace(SPACES, "").replaceAll("\u2212", "-");
  if (typed === "") return how.optional ? null : 0;
  let value: number;
  if (how.human) {
    try {
      value = parseHumanNumber(typed);
    } catch {
      throw new Error("That isn’t a whole number. Type one such as 5000 or 5k.");
    }
  } else {
    const n = parseInt64(typed);
    if (n === null) throw new Error("That isn’t a whole number.");
    value = Number(n);
  }
  if (!Number.isSafeInteger(value)) throw new Error("That number is too large.");
  if ((how.min !== undefined && value < how.min) || (how.max !== undefined && value > how.max)) {
    if (how.min !== undefined && how.max !== undefined) throw new Error(`It has to be between ${swedish(String(how.min))} and ${swedish(String(how.max))}.`);
    throw new Error(how.min !== undefined ? `It has to be at least ${swedish(String(how.min))}.` : `It has to be at most ${swedish(String(how.max!))}.`);
  }
  return value;
}

export function showWhole(value: number | null): string {
  return value === null ? "" : swedish(String(value));
}

// ---- dates ------------------------------------------------------------------

/** A date as it is stored. In an Event it is days after the Event's date, and the date itself is empty. */
export interface Dated {
  date: string;
  offset: number | null;
}

/** The day a stored date is on with its Event where it is now, or undefined for none. */
export function shownDay(dated: Dated, event: { date: string } | undefined): Day | undefined {
  if (event) return dated.offset === null || event.date === "" ? undefined : dayOf(event.date) + dated.offset;
  return dated.date === "" ? undefined : dayOf(dated.date);
}

/** A plain date: YYYY-MM-DD of a day there is, or "" where the field may be left empty. */
export function readDate(text: string, optional = false): string {
  const typed = text.trim();
  if (typed === "") {
    if (optional) return "";
    throw new Error("Choose a date.");
  }
  try {
    return dateOf(parseDate(typed));
  } catch {
    throw new Error(`“${typed}” isn’t a date, such as 2027-09-30.`);
  }
}

/**
 * A date of an entry that may be in an Event. There it is a date or days after
 * the Event's date, such as +20 or -5, and is stored as the days. Nothing typed
 * is the Event's own date, as in pefigo, or no date where it may be left empty.
 */
export function readEventDate(text: string, event: { date: string } | undefined, optional = false): Dated {
  const typed = text.trim().replaceAll("\u2212", "-");
  if (typed === "") {
    if (optional) return { date: "", offset: null };
    if (event) return { date: "", offset: 0 };
    throw new Error("Choose a date.");
  }
  let day: Day | undefined;
  try {
    day = parseDate(typed);
  } catch {
    // Then it may be days after the Event.
  }
  if (day !== undefined) return event ? { date: "", offset: day - dayOf(event.date) } : { date: dateOf(day), offset: null };
  let days: number;
  try {
    days = parseDays(typed);
  } catch {
    throw new Error(
      event
        ? `“${typed}” is neither a date, such as 2027-09-30, nor days after the Event’s date, such as +20.`
        : `“${typed}” isn’t a date, such as 2027-09-30.`,
    );
  }
  if (!event) throw new Error("Days after an Event’s date, such as +20, need an Event.");
  if (!Number.isSafeInteger(days)) throw new Error("That is too many days.");
  return { date: "", offset: days };
}

/** A stored date in the text of its field: the date, or in an Event the days after it, such as +20. */
export function showEventDate(dated: Dated, event: { date: string } | undefined): string {
  if (event) return dated.offset === null ? "" : formatDays(dated.offset);
  return dated.date;
}
