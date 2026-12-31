// Date patterns: which days something happens on, as year-month-day, each
// part *, */n or a number. `*-*-25` is the 25th of every month and `*-*/3-01`
// the first of every third month. They are goslu's date.Cron, matched the way
// it matches them: by comparing texts.
//
// One thing is pefi's own: the day may be `last`, the last day of a month
// whichever it is. `*-*-31` skips the months without a 31st, as in pefigo,
// and `*-*-last` has them all. pefigo takes no such pattern.
import { type Day, parts } from "./day.ts";

/** strconv.Atoi for a whole number that must be positive: an optional sign and digits, within an int64. */
function positiveInt(text: string): number | undefined {
  if (!/^[+-]?[0-9]+$/.test(text)) return undefined;
  const n = BigInt(text);
  if (n <= 0n || n > 9223372036854775807n) return undefined;
  return Number(n);
}

/** Without one leading zero, as goslu compares a part with the day's own text. */
function withoutZero(text: string): string {
  return text.startsWith("0") ? text.slice(1) : text;
}

/** Whether a part of a pattern matches a part of a date, given as the date writes it: 2026, 03, 07. */
function partMatches(part: string, value: string): boolean {
  if (part === "*") return true;
  if (part.startsWith("*/")) {
    // Every value that n divides: *-*/3-* is March, June, September and December.
    const n = positiveInt(part.slice(2));
    return n !== undefined && Number(value) % n === 0;
  }
  // 1 and 01 match the first. 001 matches nothing, and neither does 31 in a month without one.
  return withoutZero(part) === withoutZero(value);
}

const two = (n: number) => String(n).padStart(2, "0");

/** The day part that is the last day of a month: the 28th, 29th, 30th or 31st, as the month has it. */
export const LAST_DAY = "last";

/**
 * A pattern made ready to match many days. It throws for a pattern that isn't
 * three parts, as goslu panics: pefigo checks patterns before it matches them.
 */
export function compile(pattern: string): (day: Day) => boolean {
  const split = pattern.split("-");
  if (split.length !== 3) throw new Error("Invalid cron format");
  const [yearPart, monthPart, dayPart] = split as [string, string, string];
  if (yearPart === "*" && monthPart === "*" && dayPart === "*") return () => true;
  const months: boolean[] = [];
  for (let m = 1; m <= 12; m++) months[m] = partMatches(monthPart, two(m));
  // The last day of a month is the one before a first.
  const monthsLast = dayPart === LAST_DAY;
  const days: boolean[] = [];
  for (let d = 1; d <= 31; d++) days[d] = monthsLast ? d >= 28 : partMatches(dayPart, two(d));
  let lastYear = NaN;
  let lastYearMatches = false;
  return (day) => {
    const p = parts(day);
    if (!days[p.day] || !months[p.month]) return false;
    if (monthsLast && parts(day + 1).day !== 1) return false;
    if (p.year !== lastYear) {
      // Go writes a year before 0 with a sign, which goslu takes for a fourth part.
      if (p.year < 0) throw new Error("Invalid date format");
      lastYear = p.year;
      lastYearMatches = partMatches(yearPart, String(p.year).padStart(4, "0"));
    }
    return lastYearMatches;
  };
}

/** Whether the pattern matches the day. See compile. */
export function matches(pattern: string, day: Day): boolean {
  return compile(pattern)(day);
}

/** A number of digits only, within an int64. */
function unsignedInt(text: string): bigint | undefined {
  if (!/^[0-9]+$/.test(text)) return undefined;
  const n = BigInt(text);
  return n > 9223372036854775807n ? undefined : n;
}

/**
 * Whether a pattern is accepted when it is saved: pefigo's validDatePattern,
 * and `last` for the day. A valid pattern can still match no day, as *-*-32.
 */
export function validPattern(pattern: string): boolean {
  const split = pattern.split("-");
  if (split.length !== 3) return false;
  return split.every((part, index) => {
    if (part === "*" || (index === 2 && part === LAST_DAY)) return true;
    if (part.startsWith("*/")) return (unsignedInt(part.slice(2)) ?? 0n) > 0n;
    return unsignedInt(part) !== undefined;
  });
}

/** pefigo's datePatternError: why the pattern of the field isn't one, in pefigo's words, or undefined when it is. */
export function patternError(field: string, pattern: string): string | undefined {
  if (validPattern(pattern)) return undefined;
  return `${field} ${JSON.stringify(pattern)} is not a date pattern: year-month-day, each *, */n or a number`;
}
