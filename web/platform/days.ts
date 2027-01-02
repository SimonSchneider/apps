// Days as text, "2026-12-24", the same day in every time zone.
const DAY = 86_400_000;

const pad = (n: number, length = 2) => String(n).padStart(length, "0");

/** A day by its number since 1970. */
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

/** The same day so many months later, or the last one of a shorter month. */
export function addMonths(day: string, months: number): string {
  if (Number.isNaN(toNumber(day))) return day;
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return within(year, month + months, date);
}

/** A day in words of a language. What isn't a day stays as it is. */
export function formatDay(day: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const n = toNumber(day);
  return Number.isNaN(n) ? day : new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(n * DAY);
}
