// When a chore is due. internal/due does the same for calendars: both have to
// pass the cases in testdata/due.json.
import { add, show, toNumber, weekday, within } from "./days.ts";
import { describeInterval } from "./interval.ts";
import type { Types } from "./schema.gen.ts";

export type Schedule = Pick<Types["chore"], "repeat" | "interval" | "on" | "date" | "createdOn" | "times" | "movedTo" | "movedFrom">;
export type LastDone = Pick<Types["done"], "day" | "due">;

/** The day on which a chore that was done count times is due, or undefined if there's nothing left to do. */
export function nextDue(c: Schedule, last: LastDone | undefined, count: number): string | undefined {
  if (isFinished(c, count)) return undefined;
  if (c.movedTo && c.movedFrom === (last?.day ?? "")) return c.movedTo;
  return unmoved(c, last);
}

export const isFinished = (c: Pick<Schedule, "repeat" | "times">, count: number): boolean => (!c.repeat && count > 0) || (c.times !== null && count >= c.times);

/** The same if nobody had moved it. */
export function unmoved(c: Schedule, last: LastDone | undefined): string {
  const start = c.date || c.createdOn;
  if (c.repeat === "days" && last) return add(last.day, Math.max(1, Math.trunc(c.interval ?? 0)));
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
