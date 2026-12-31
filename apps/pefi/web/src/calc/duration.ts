/**
 * Durations, which are whole numbers of days. Typed, one is 1y2m3w4d, where a
 * week is 7 days, a month 30 and a year 365. The days of an entry after its
 * Event's date are typed as a number with a sign instead: +20 or -5.
 *
 * Every function here throws where pefigo gives an error.
 */
import { parseInt64, trimSpace, wrapInt64 } from "./gonum.ts";

/** A number of days. */
export type Duration = number;

const UNITS = [
  ["y", 365],
  ["m", 30],
  ["w", 7],
  ["d", 1],
] as const;

/** The days of a duration such as 1y2m3w4d or -5d. The units may come in any order, more than once, and in capitals. */
export function parseDuration(text: string): Duration {
  if (text === "") throw new Error("a duration is needed, such as 1y6m");
  const fail = (why: string) => new Error(`"${text}" is not a duration, such as 1y6m: ${why}`);
  const negative = text.startsWith("-");
  const rest = (negative ? text.slice(1) : text).toLowerCase();
  // pefigo counts in 64 bits, and a number that is too large wraps around.
  let days = 0n;
  let start = 0;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i]!;
    if (c >= "0" && c <= "9") continue;
    const unit = UNITS.find(([letter]) => letter === c);
    if (!unit) throw fail(`${c} is not d, w, m or y`);
    if (i === start) throw fail(`no number before ${c}`);
    const count = parseInt64(rest.slice(start, i));
    if (count === null) throw fail(`${rest.slice(start, i)} is too large`);
    days = wrapInt64(days + count * BigInt(unit[1]));
    start = i + 1;
  }
  if (start < rest.length) throw fail("no d, w, m or y at the end");
  // A minus alone is 0 days in pefigo, not an error.
  return Number(wrapInt64(negative ? -days : days));
}

/** The text of a number of days, in the largest units that fit: 400 is 1y1m5d. 0 days is the empty text. */
export function formatDuration(days: Duration): string {
  let text = days < 0 ? "-" : "";
  let left = Math.abs(days);
  for (const [letter, size] of UNITS) {
    const count = Math.trunc(left / size);
    if (count === 0) continue;
    left -= count * size;
    text += `${count}${letter}`;
  }
  return text;
}

/** The days an entry is after its Event's date, as typed: a whole number with an optional sign. */
export function parseDays(text: string): Duration {
  const days = parseInt64(trimSpace(text));
  if (days === null) throw new Error(`"${text}" is not a whole number of days, such as +20 or -5`);
  return Number(days);
}

/** Days after an Event's date, always with their sign: +20, -5, +0. */
export function formatDays(days: Duration): string {
  return days < 0 ? `${days}` : `+${days}`;
}
