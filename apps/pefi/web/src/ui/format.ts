// How pefi writes amounts, percent, dates and durations. Numbers read the
// Swedish way, and the words are English. Nothing here asks the device for its
// locale, so the same value gives the same text everywhere.
import { dayOf, fromParts, weekday } from "../calc/day.ts";

/** A space that a line doesn't break at, so an amount stays in one piece. */
const NBSP = "\u00a0";
/** A real minus sign, as wide as a plus. */
const MINUS = "\u2212";
/** What stands for a number that isn't one. */
const NONE = "–";

/** Whole digits in groups of three: 1 234 567. */
function grouped(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+$)/g, NBSP);
}

/** A number without its sign, rounded half away from zero as pefigo's math.Round does. */
function unsigned(abs: number, decimals: number): string {
  const [whole, fraction] = abs.toFixed(decimals).split(".");
  return grouped(whole!) + (fraction ? `,${fraction}` : "");
}

/** The sign that is left after rounding: −0,4 is 0, not −0. */
function signOf(value: number, decimals: number): -1 | 0 | 1 {
  if (Number(Math.abs(value).toFixed(decimals)) === 0) return 0;
  return value < 0 ? -1 : 1;
}

/** A number: `1 234 567`, `−1 234,5`. */
export function num(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return NONE;
  return (signOf(value, decimals) < 0 ? MINUS : "") + unsigned(Math.abs(value), decimals);
}

/** What stands after an amount: kr for kronor, which is also the currency when none is given. */
export function unit(currency = "SEK"): string {
  // The signs are pefigo's (pkg/currency), which puts them before the number. Here they come after, as in Swedish.
  return { "": "kr", SEK: "kr", EUR: "€", USD: "$", GBP: "£" }[currency] ?? currency;
}

/** An amount in whole kronor: `1 234 567 kr`, `−500 kr`, `12 €`. */
export function amount(value: number, currency?: string): string {
  if (!Number.isFinite(value)) return NONE;
  return `${num(value)}${NBSP}${unit(currency)}`;
}

/** A change: `+12 300 kr`, `−500 kr`, and `0 kr` for none. */
export function signedAmount(value: number, currency?: string): string {
  return (signOf(value, 0) > 0 ? "+" : "") + amount(value, currency);
}

const UNITS = [
  { size: 1e3, sek: "tkr", other: "T" },
  { size: 1e6, sek: "mkr", other: "M" },
  { size: 1e9, sek: "mdkr", other: "" },
];

/** What stands after a number of thousands, millions or billions: `mkr`, `MEUR`. */
function compactUnit(u: (typeof UNITS)[number], currency = "SEK"): string {
  return currency === "" || currency === "SEK" ? u.sek : u.other + currency;
}

/**
 * An amount for where there's little room: `9 500 kr`, `12,5 tkr`, `350 tkr`,
 * `1,2 mkr`, `2,1 mdkr`. In full below 10 000, and then with three digits at most.
 * Other currencies as business Swedish writes them: `350 TEUR`, `1,2 MEUR`.
 */
export function compactAmount(value: number, currency?: string): string {
  if (!Number.isFinite(value)) return NONE;
  const abs = Math.abs(value);
  if (abs < 9999.5) return amount(value, currency);
  const sek = currency === undefined || currency === "" || currency === "SEK";
  const units = sek ? UNITS : UNITS.slice(0, 2);
  for (const u of units) {
    const scaled = abs / u.size;
    const decimals = scaled < 99.95 ? 1 : 0;
    // 999 950 is 1 mkr, not 1 000 tkr.
    if (Number(scaled.toFixed(decimals)) >= 1000 && u !== units.at(-1)) continue;
    const text = unsigned(scaled, decimals).replace(/,0$/, "");
    return `${value < 0 ? MINUS : ""}${text}${NBSP}${compactUnit(u, currency)}`;
  }
  return amount(value, currency);
}

/**
 * How to write the amounts along an axis: one unit for all of them, chosen by
 * the largest, with as many decimals as the step between them needs. So an axis
 * reads `0`, `0,5 mkr`, `1 mkr`, `1,5 mkr`, and never mixes tkr and mkr.
 */
export function axisAmounts(ticks: readonly number[], currency?: string): (value: number) => string {
  const max = Math.max(0, ...ticks.map(Math.abs));
  const steps = ticks.slice(1).map((t, i) => Math.abs(t - ticks[i]!)).filter((s) => s > 0);
  const step = steps.length ? Math.min(...steps) : max;
  const sek = currency === undefined || currency === "" || currency === "SEK";
  const u = max < 10_000 ? undefined : UNITS.findLast((u, i) => max >= u.size && (sek || i < 2));
  const size = u?.size ?? 1;
  const decimals = [0, 1, 2].find((d) => Number.isInteger(Number(((step / size) * 10 ** d).toFixed(6)))) ?? 3;
  const suffix = u ? compactUnit(u, currency) : unit(currency);
  return (value) => {
    if (signOf(value / size, decimals) === 0) return "0";
    return `${num(value / size, decimals)}${NBSP}${suffix}`;
  };
}

/**
 * From one amount to another with the unit once, for a band: `9,2–13 mkr`,
 * `950–2 400 kr`. Below zero it's `−2,5 to −1,2 mkr`, as a dash next to a
 * minus can't be read.
 */
export function amountRange(lo: number, hi: number, currency?: string): string {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return NONE;
  const max = Math.max(Math.abs(lo), Math.abs(hi));
  const sek = currency === undefined || currency === "" || currency === "SEK";
  const u = max < 9999.5 ? undefined : UNITS.findLast((u, i) => max >= u.size && (sek || i < 2));
  const size = u?.size ?? 1;
  const decimals = !u ? 0 : max / size < 10 ? 2 : max / size < 100 ? 1 : 0;
  const text = (value: number) => (decimals ? num(value / size, decimals).replace(/,?0+$/, "") : num(value / size));
  const between = signOf(lo / size, decimals) < 0 || signOf(hi / size, decimals) < 0 ? " to " : "–";
  return `${text(lo)}${between}${text(hi)}${NBSP}${u ? compactUnit(u, currency) : unit(currency)}`;
}

/** A fraction as percent: 0.05 is `5 %`. With decimals, at most that many: 0.0525 is `5,25 %` and 0.05 stays `5 %`. */
export function percent(fraction: number, decimals = 0): string {
  if (!Number.isFinite(fraction)) return NONE;
  const text = num(fraction * 100, decimals);
  return `${decimals > 0 ? text.replace(/,?0+$/, "") : text}${NBSP}%`;
}

/** A change in percent: `+2,5 %`, `−1 %`. */
export function signedPercent(fraction: number, decimals = 0): string {
  return (signOf(fraction * 100, decimals) > 0 ? "+" : "") + percent(fraction, decimals);
}

// ---- dates ------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface Ymd {
  year: number;
  month: number;
  day: number;
}

/** The parts of a stored date, read from its text and never through a Date. */
function ymd(date: string): Ymd | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return undefined;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { year, month, day } : undefined;
}

/** The name of a month, 1 to 12: `December`, or `Dec`. */
/** 1st, 2nd, 3rd, 11th, 22nd. */
export const nth = (n: number): string => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

export function monthName(month: number, short = false): string {
  const name = MONTHS[month - 1] ?? "";
  return short ? name.slice(0, 3) : name;
}

/** `31 Dec 2026`, in one piece. What isn't a date comes back as it is. */
export function shortDate(date: string): string {
  const d = ymd(date);
  return d ? `${d.day}${NBSP}${monthName(d.month, true)}${NBSP}${d.year}` : date;
}

/** `31 Dec`, for where the year is clear. */
export function dayMonth(date: string): string {
  const d = ymd(date);
  return d ? `${d.day}${NBSP}${monthName(d.month, true)}` : date;
}

/** `31 December 2026` */
export function longDate(date: string): string {
  const d = ymd(date);
  return d ? `${d.day} ${monthName(d.month)} ${d.year}` : date;
}

/** `Thursday 31 December 2026` */
export function fullDate(date: string): string {
  const d = ymd(date);
  return d ? `${WEEKDAYS[weekday(dayOf(date))]} ${longDate(date)}` : date;
}

/** `December 2026` */
export function monthYear(date: string): string {
  const d = ymd(date);
  return d ? `${monthName(d.month)} ${d.year}` : date;
}

/** `Dec 2026`, in one piece. */
export function shortMonthYear(date: string): string {
  const d = ymd(date);
  return d ? `${monthName(d.month, true)}${NBSP}${d.year}` : date;
}

/** `2026` */
export function yearOf(date: string): string {
  return ymd(date) ? date.slice(0, 4) : date;
}

// ---- durations --------------------------------------------------------------

/** A month later on the same day, or on the month's last day if it has no such day: 31 January is 28 February. */
function addMonths(d: Ymd, months: number): number {
  const first = fromParts(d.year, d.month + months, 1);
  const length = fromParts(d.year, d.month + months + 1, 1) - first;
  return first + Math.min(d.day, length) - 1;
}

const counted = (n: number, word: string): string => `${n}${NBSP}${word}${n === 1 ? "" : "s"}`;

/**
 * The time from one date to a later one, by the calendar, in its two largest
 * parts at most: `12 days`, `3 months`, `1 year 4 months`, `30 years`. Days
 * are left out from a month on. The order of the dates doesn't matter.
 */
export function duration(from: string, to: string): string {
  let [a, b] = [ymd(from), ymd(to)];
  if (!a || !b) return NONE;
  if (dayOf(from) > dayOf(to)) [a, b] = [b, a];
  const end = fromParts(b.year, b.month, b.day);
  let months = (b.year - a.year) * 12 + (b.month - a.month);
  if (addMonths(a, months) > end) months--;
  if (months < 1) return counted(end - fromParts(a.year, a.month, a.day), "day");
  const [years, rest] = [Math.floor(months / 12), months % 12];
  if (years < 1) return counted(rest, "month");
  return rest ? `${counted(years, "year")} ${counted(rest, "month")}` : counted(years, "year");
}

/** When a date is, seen from today: `today`, `in 3 months`, `2 years 1 month ago`. */
export function fromToday(today: string, date: string): string {
  if (!ymd(today) || !ymd(date)) return NONE;
  if (today === date) return "today";
  return dayOf(date) > dayOf(today) ? `in${NBSP}${duration(today, date)}` : `${duration(date, today)} ago`;
}
