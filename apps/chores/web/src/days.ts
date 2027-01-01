// Days as text, "2026-12-24", the same day in every time zone.
const DAY = 86_400_000;

const pad = (n: number, length = 2) => String(n).padStart(length, "0");

/** A day by its number since 1970, as the old app counts them. */
export const fromNumber = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);

/** NaN if it isn't a day. */
export const toNumber = (day: string): number => (/^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) / DAY : NaN);

export function add(day: string, days: number): string {
  const n = toNumber(day);
  return Number.isNaN(n) ? day : fromNumber(n + days);
}

/** How many days it is from one to the other. */
export const between = (from: string, to: string): number => toNumber(to) - toNumber(from);

/** The day it is here and now. */
export function today(now = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** 1 is Monday, and 7 Sunday. */
export const weekday = (day: string): number => ((new Date(toNumber(day) * DAY).getUTCDay() + 6) % 7) + 1;

/** A day of a month, or its last one if the month is shorter. Months count from 1, and can go past 12. */
export function within(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/** "24 December", with the weekday or the year if they help. */
export function show(day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }): string {
  const n = toNumber(day);
  return Number.isNaN(n) ? day : new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(n * DAY);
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
