// How the dashboard writes numbers and dates.
import { fmtWeight } from "../log/logic.ts";

export const int = (n: number): string => Math.round(n).toLocaleString();
export const kg = (w: number): string => (w > 0 ? `${fmtWeight(w)} kg` : "Bodyweight");
export const signed = (n: number): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmtWeight(Math.abs(n))}`;
export const date = (ts: number, opts: Intl.DateTimeFormatOptions): string => new Date(ts).toLocaleDateString(undefined, opts);
export const fullDate = (ts: number): string => date(ts, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDate = (ts: number): string => date(ts, { day: "numeric", month: "short", year: "numeric" });

const two = (n: number) => String(n).padStart(2, "0");

/** For date fields: YYYY-MM-DD. */
export function dateValue(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** For time fields: HH:MM. */
export function timeValue(ts: number): string {
  const d = new Date(ts);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** What date and time fields say, or null if that is no usable past moment. */
export function readStart(day: string, time: string, now = Date.now()): number | null {
  const ts = new Date(`${day}T${time}`).getTime();
  return ts > new Date(2000, 0, 1).getTime() && ts <= now ? ts : null;
}
