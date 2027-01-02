// Days, and how a chore repeats, in words.
import { between, formatDay, today } from "platform/days.ts";
import type { Schedule } from "platform/due.ts";
import { describeInterval } from "./interval.ts";

/** "24 December", with the weekday or the year if they help. */
export function show(day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }): string {
  return formatDay(day, "en-GB", options);
}

/** The day of a moment, here: "24 December", with the year if it's another one than now. */
export function dayAt(ms: number, now = today()): string {
  const day = today(new Date(ms));
  return show(day, day.slice(0, 4) === now.slice(0, 4) ? undefined : { day: "numeric", month: "long", year: "numeric" });
}

/** A day as people say it: "Today", "Tomorrow", "Friday", "24 December". */
export function near(day: string, now: string): string {
  const days = between(now, day);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days > 1 && days < 7) return show(day, { weekday: "long" });
  return show(day, day.slice(0, 4) === now.slice(0, 4) ? undefined : { day: "numeric", month: "long", year: "numeric" });
}

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** How it repeats: "Every 2 weeks", "Every Monday and Thursday". */
export function describe(c: Pick<Schedule, "repeat" | "interval" | "on">): string {
  if (c.repeat === "days") return describeInterval(c.interval ?? 1);
  if (c.repeat !== "on") return "Once";
  const [kind, ...values] = c.on.split(" ");
  if (kind === "week") {
    const names = values.map((n) => weekdays[Number(n) - 1]);
    return `Every ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`;
  }
  if (kind === "month") return `On day ${values[0]} of every month`;
  return `Every year on ${show(`2000-${values[0]}`)}`;
}
