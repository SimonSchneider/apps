// Days, costs and how a task repeats, in words of the language that shows.
import { between, formatDay } from "platform/days.ts";
import type { Schedule } from "platform/due.ts";
import { words } from "./words.ts";

/** "today", "tomorrow", "11 Jan", or "11 Jan 2028" in another year. */
export function near(day: string, now: string): string {
  const days = between(now, day);
  const t = words.days;
  if (days === 0) return t.today;
  if (days === 1) return t.tomorrow;
  if (days === -1) return t.yesterday;
  return short(day, day.slice(0, 4) !== now.slice(0, 4));
}

/** "11 Jan", with the year if that's asked for. */
export const short = (day: string, year = false): string => formatDay(day, words.locale, { day: "numeric", month: "short", ...(year && { year: "numeric" }) });

/** "Mon" or "Monday", for 1 to 7. */
export const weekday = (n: number, length: "short" | "long" = "long"): string => formatDay(`2024-01-0${n}`, words.locale, { weekday: length }); // which began with a Monday

/** "3 months" is 3 and "months", and so is 36 months 3 and "years". */
export type Unit = "days" | "weeks" | "months" | "years";
export function partsOf(c: Pick<Schedule, "repeat" | "interval">): { n: number; unit: Unit } {
  const n = Math.max(1, Math.trunc(c.interval ?? 1));
  const [small, large, size] = c.repeat === "months" ? (["months", "years", 12] as const) : (["days", "weeks", 7] as const);
  return n % size === 0 ? { n: n / size, unit: large } : { n, unit: small };
}

/** How it repeats: "Every 3 months", "Every Monday and Thursday". */
export function repeats(c: Pick<Schedule, "repeat" | "interval" | "on">): string {
  const t = words.upkeep.repeats;
  if (c.repeat === "days" || c.repeat === "months") {
    const { n, unit } = partsOf(c);
    return t.every(n, unit);
  }
  const [kind, ...values] = c.on.split(" ");
  const value = values[0];
  if (c.repeat !== "on" || !value) return t.once;
  if (kind === "week") return t.weekly(new Intl.ListFormat(words.locale).format(values.map((n) => weekday(Number(n)))));
  if (kind === "month") return t.monthly(value);
  return t.yearly(formatDay(`2000-${value}`, words.locale, { day: "numeric", month: "long" }));
}

/** An amount with its currency: "1 890 kr". */
export const cost = (amount: number, currency: string): string =>
  new Intl.NumberFormat(words.locale, { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount);

/** For the middle of a line, where "Every month" starts with a small letter. */
export const inLine = (text: string): string => text.charAt(0).toLocaleLowerCase(words.locale) + text.slice(1);

/** "March", of "2027-03" or a day in it. */
export function monthName(month: string): string {
  const name = formatDay(`${month.slice(0, 7)}-01`, words.locale, { month: "long" });
  return name.charAt(0).toLocaleUpperCase(words.locale) + name.slice(1);
}
