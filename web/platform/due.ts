// When something that comes back is due, such as a chore, for the apps and their
// servers. test/testdata/due.json has cases for it.
//
// When it's due is never stored. It follows from what people said about it and
// from when it was done, so that two people can do things offline and none of
// it gets lost.
import { add, addMonths, toNumber, weekday, within } from "./days.ts";

/** What people said about when to do it. An app's type has these as fields. */
export interface Schedule {
  /**
   * "days" is so many days after it was last done, "months" so many months,
   * "on" is on certain days, and "" is once.
   */
  repeat: string;
  /** How many, for "days" and "months". */
  interval: number | null;
  /**
   * The days, for "on": "week 1 4" is Mondays and Thursdays, "month 31" the
   * last day of a month if it's shorter, and "year 12-24" Christmas Eve.
   */
  on: string;
  /** When it's due for the first time, or "" for at once. */
  date: string;
  /** The day it was made. */
  createdOn: string;
  /** How often to do it in all, or null for as long as it's there, if the app has such a limit. */
  times?: number | null;
  /**
   * Someone moved it to another day, "tomorrow" for example. That only counts
   * while the day it was last done is still movedFrom, which is "" for never.
   * So doing it ends the move, without a write that could get lost.
   */
  movedTo: string;
  movedFrom: string;
}

/** The last time that it was done. */
export interface LastDone {
  day: string;
  /**
   * The day it was due then, before anyone moved it. Doing Monday's chore on
   * Sunday counts for Monday.
   */
  due: string;
}

/** The day on which something that was done count times is due, or undefined if there's nothing left to do. */
export function nextDue(c: Schedule, last: LastDone | undefined, count: number): string | undefined {
  if (isFinished(c, count)) return undefined;
  if (c.movedTo && c.movedFrom === (last?.day ?? "")) return c.movedTo;
  return unmoved(c, last);
}

export const isFinished = (c: Pick<Schedule, "repeat" | "times">, count: number): boolean => (!c.repeat && count > 0) || (c.times != null && count >= c.times);

/** The same if nobody had moved it. */
export function unmoved(c: Schedule, last: LastDone | undefined): string {
  const start = c.date || c.createdOn;
  const every = Math.max(1, Math.trunc(c.interval ?? 0));
  if (c.repeat === "days" && last) return add(last.day, every);
  if (c.repeat === "months" && last) return addMonths(last.day, every);
  if (c.repeat === "on") {
    const after = !last ? add(start, -1) : last.day > last.due ? last.day : last.due;
    return following(c.on, after) ?? (last ? add(last.day, 1) : start);
  }
  return start;
}

/** The first of the days after another, or undefined if they make no sense. */
function following(on: string, after: string): string | undefined {
  const [kind, ...values] = on.split(" ").filter(Boolean);
  const value = values[0];
  if (!value || Number.isNaN(toNumber(after))) return undefined;
  const [year, month] = [Number(after.slice(0, 4)), Number(after.slice(5, 7))];
  const later = (days: string[]) => days.find((day) => day > after);
  if (kind === "week") return later([1, 2, 3, 4, 5, 6, 7].map((n) => add(after, n)).filter((day) => values.includes(String(weekday(day)))));
  if (kind === "month") {
    const n = Number(value);
    return n >= 1 && n <= 31 ? later([within(year, month, n), within(year, month + 1, n)]) : undefined;
  }
  if (kind === "year" && !Number.isNaN(toNumber(`2000-${value}`))) {
    const [m, d] = value.split("-").map(Number) as [number, number];
    return later([within(year, m, d), within(year + 1, m, d)]);
  }
  return undefined;
}

/** The day it was due before someone moved it, or undefined if nobody did, or it was done since. */
export function dueBefore(c: Schedule, last: LastDone | undefined, count: number): string | undefined {
  return !isFinished(c, count) && c.movedTo && c.movedFrom === (last?.day ?? "") ? unmoved(c, last) : undefined;
}

/** What to write to move it to another day until it's done. */
export const moveTo = (day: string, last: LastDone | undefined): Pick<Schedule, "movedTo" | "movedFrom"> => ({ movedTo: day, movedFrom: last?.day ?? "" });

/**
 * Whether doing it on a day has to end a move with a write. Usually it's then
 * done on another day than before, which ends it. This is for a second time on
 * the same day.
 */
export const staysMoved = (c: Schedule, last: LastDone | undefined, day: string): boolean => !!c.movedTo && c.movedFrom === day && last?.day === day;

/**
 * Whether a change is about when to do it. Where it was moved to, and which day
 * it was last done for, were about how it used to repeat, so they're cleared.
 */
export const reschedules = (changed: Partial<Schedule>): boolean => (["repeat", "interval", "on", "date"] as const).some((name) => name in changed);
