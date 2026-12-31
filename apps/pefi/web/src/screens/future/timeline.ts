// The time line of the Future: the Events and the Special Dates together, in
// the order of their days, from today on and before. And the strip above it,
// which places what is ahead along a line, so that it shows how far apart
// things are.
import type { Row } from "platform/sync/store.ts";
import { type Day, dayOf, fromParts, parts } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";

/** An Event or a Special Date on its day. */
export interface Moment {
  kind: "event" | "date";
  id: string;
  name: string;
  /** "" for one without a date. */
  date: string;
  /** Day 0 for one without a date, which is where pefigo places it. */
  day: Day;
  event?: Row<"event">;
  special?: Row<"specialDate">;
}

const isDate = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text);

const compare = <T>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

/** By day, then Events before Special Dates, then by name and ID, as pefigo lists each of them. */
function byDay(a: Moment, b: Moment): number {
  return compare(a.day, b.day) || compare(a.kind === "event" ? 0 : 1, b.kind === "event" ? 0 : 1) || compare(a.name, b.name) || compare(a.id, b.id);
}

/** Every Event and Special Date, oldest first. */
export function momentsOf(book: Pick<Book, "event" | "specialDate">): Moment[] {
  const at = (date: string) => (isDate(date) ? { date, day: dayOf(date) } : { date: "", day: 0 });
  return [
    ...book.event.map((event): Moment => ({ kind: "event", id: event.id, name: event.name, ...at(event.date), event })),
    ...book.specialDate.map((special): Moment => ({ kind: "date", id: special.id, name: special.name, ...at(special.date), special })),
  ].sort(byDay);
}

export interface Timeline {
  /** From today on, soonest first. */
  ahead: Moment[];
  /** Before today, latest first. */
  earlier: Moment[];
}

export function timelineOf(book: Pick<Book, "event" | "specialDate">, today: Day): Timeline {
  const all = momentsOf(book);
  return { ahead: all.filter((m) => m.day >= today), earlier: all.filter((m) => m.day < today).reverse() };
}

/** What is ahead, under the year it is in. */
export function byYear(moments: readonly Moment[]): { year: number; moments: Moment[] }[] {
  const years: { year: number; moments: Moment[] }[] = [];
  for (const moment of moments) {
    const year = parts(moment.day).year;
    const last = years.at(-1);
    if (last && last.year === year) last.moments.push(moment);
    else years.push({ year, moments: [moment] });
  }
  return years;
}

export interface Strip {
  from: Day;
  to: Day;
  /** The years marked along the line, each at its 1 January, as a share of the line from 0 to 1. */
  ticks: { year: number; at: number }[];
  /** What is ahead, in its order, each at its share of the line. */
  marks: { moment: Moment; at: number }[];
}

/** At most this many years are named along the line: more of them don't fit a phone. */
const MOST_TICKS = 6;

/** A year this near the start of the line isn't named: "Today" stands there. */
const NEAR = 0.2;

/**
 * The line from today to the last thing ahead, and at least a year long, with
 * a little room after the last. The years are marked every 1, 2, 5, 10, 20 or
 * 50 years, whichever is the shortest that names six at most.
 */
export function stripOf(ahead: readonly Moment[], today: Day): Strip | undefined {
  const last = ahead.at(-1);
  if (!last) return undefined;
  const span = Math.max(last.day - today, 365);
  const to = today + Math.ceil(span * 1.04);
  const share = (day: Day) => (day - today) / (to - today);
  const [first, final] = [parts(today).year + 1, parts(to).year];
  const step = [1, 2, 5, 10, 20, 50, 100].find((n) => Math.floor(final / n) - Math.ceil(first / n) + 1 <= MOST_TICKS) ?? 100;
  const ticks: Strip["ticks"] = [];
  for (let year = Math.ceil(first / step) * step; year <= final; year += step) {
    const day = fromParts(year, 1, 1);
    if (day <= to && share(day) >= NEAR) ticks.push({ year, at: share(day) });
  }
  return { from: today, to, ticks, marks: ahead.map((moment) => ({ moment, at: share(moment.day) })) };
}
