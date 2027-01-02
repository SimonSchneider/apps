// How AI agents say which day it is, and when something comes back, in every
// app that has things to do again. platform/due.ts says what comes of it.
import { add, toNumber } from "../web/platform/days.ts";
import type { Schedule } from "../web/platform/due.ts";
import { Problem, type Input } from "./mcp.ts";

/** Returns the day, if there is such a day. "" and undefined are fine, and mean that there's none. */
export function checkDay<T extends string | undefined>(day: T): T {
  if (day && (Number.isNaN(toNumber(day)) || add(day, 0) !== day)) throw new Problem(`There's no such day as ${day}. Write it as 2026-12-24.`);
  return day;
}

/** The day it is in UTC, give or take, as it's another one elsewhere. */
export const around = (days: number): string => add(new Date().toISOString().slice(0, 10), days);

export const dayInput = (description: string): Input => ({ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description });

/** About a hundred years, in days. */
const LONGEST = 36_500;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The one of these that's there says how something repeats. */
export interface Repeats {
  days_between?: number;
  months_between?: number;
  weekdays?: string[];
  day_of_month?: number;
  day_of_year?: string;
  once_on?: string;
}

/** For the input of a tool. months is for an app that has those. */
export const repeatsInput = ({ months = false } = {}): Record<string, Input> => ({
  days_between: { type: "integer", minimum: 1, maximum: LONGEST, description: "So many days after it was last done. A new one is due at once" },
  ...(months && { months_between: { type: "integer", minimum: 1, maximum: 1200, description: "So many months after it was last done. 12 for every year" } }),
  weekdays: { type: "array", minItems: 1, items: { type: "string", enum: weekdays } },
  day_of_month: { type: "integer", minimum: 1, maximum: 31, description: "The last day if the month is shorter" },
  day_of_year: { type: "string", pattern: "^\\d{2}-\\d{2}$", description: "Every year on this day, such as 12-24" },
  once_on: dayInput("The day, for one that doesn't repeat"),
});

const never = { interval: null, on: "", date: "" };

/** How something repeats, by the one argument that says so, or undefined if none does. */
export function scheduleOf(a: Repeats): Pick<Schedule, "repeat" | "interval" | "on" | "date"> | undefined {
  const given = (["days_between", "months_between", "weekdays", "day_of_month", "day_of_year", "once_on"] as const).filter((name) => a[name] !== undefined);
  if (given.length > 1) throw new Problem(`Give only one of ${given.join(" and ")}.`);
  if (a.days_between !== undefined) return { ...never, repeat: "days", interval: a.days_between };
  if (a.months_between !== undefined) return { ...never, repeat: "months", interval: a.months_between };
  if (a.weekdays) return { ...never, repeat: "on", on: `week ${weekdays.flatMap((day, i) => (a.weekdays!.includes(day) ? [i + 1] : [])).join(" ")}` };
  if (a.day_of_month !== undefined) return { ...never, repeat: "on", on: `month ${a.day_of_month}` };
  if (a.day_of_year !== undefined) {
    checkDay(`2000-${a.day_of_year}`);
    return { ...never, repeat: "on", on: `year ${a.day_of_year}` };
  }
  return a.once_on === undefined ? undefined : { ...never, repeat: "", date: checkDay(a.once_on) };
}

/** The same the other way: how something repeats, as an agent would say it. */
export function repeatsOf(c: Pick<Schedule, "repeat" | "interval" | "on">): Repeats {
  const every = Math.max(1, Math.trunc(c.interval ?? 1));
  if (c.repeat === "days") return { days_between: every };
  if (c.repeat === "months") return { months_between: every };
  const [kind, ...values] = c.repeat === "on" ? c.on.split(" ") : [];
  if (kind === "week") return { weekdays: values.flatMap((n) => weekdays[Number(n) - 1] ?? []) };
  if (kind === "month") return { day_of_month: Number(values[0]) };
  if (kind === "year") return { day_of_year: values[0] ?? "" };
  return {};
}
