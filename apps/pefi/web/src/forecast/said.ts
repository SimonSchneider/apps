// How a forecast's state is said: how far it is, how long it took, and what
// to do when there is none.
import type { TaxQuestion } from "../tax/answers.ts";
import { num } from "../ui/format.ts";
import type { Forecast } from "./follow.ts";

/** How long something took: `0,4 s`, `12 s`, `1 min 5 s`. */
export function took(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 9.95) return `${num(seconds, 1)}\u00a0s`;
  if (seconds < 59.5) return `${num(seconds)}\u00a0s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}\u00a0min${whole % 60 ? ` ${whole % 60}\u00a0s` : ""}`;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** When something was done, by the device's own clock: `14:05` of today, or else `31 Dec 14:05`. */
export function when(at: number, now: Date = new Date()): string {
  const then = new Date(at);
  const time = `${pad(then.getHours())}:${pad(then.getMinutes())}`;
  const same = then.getFullYear() === now.getFullYear() && then.getMonth() === now.getMonth() && then.getDate() === now.getDate();
  if (same) return time;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][then.getMonth()]!;
  return `${then.getDate()}\u00a0${month}${then.getFullYear() === now.getFullYear() ? "" : `\u00a0${then.getFullYear()}`} ${time}`;
}

/** How far a forecast is, and once it is done what it is made of and how long that took on this device. Nothing for one that failed. */
export function progressSaid(forecast: Forecast): string | undefined {
  const { points } = forecast;
  if (forecast.error !== undefined) return undefined;
  if (forecast.running) {
    if (forecast.again) return "Working it out again…";
    if (!points || points.samples === 0 || points.days.length === 0) return "Working out the forecast…";
    // Following futures, the forecast is whole and grows steadier. Redrawing, it grows day by day.
    if (points.reported < points.days.length) return `Working it out: ${num(points.reported)} of ${num(points.days.length)} days`;
    return `Working it out: ${num(points.samples)} of ${num(points.of)} futures`;
  }
  if (!points || forecast.tookMs === undefined) return undefined;
  if (points.days.length === 0) return undefined;
  const made = `${num(points.samples)} futures in ${took(forecast.tookMs)} on this device`;
  return forecast.kept && forecast.at !== undefined ? `${made}, kept from ${when(forecast.at)}` : made;
}

/**
 * What Skatteverket's data lacks, in a few words: "the tax rate of 2026 and
 * tax table 32 of 2027". A table that is here without its column 5, which
 * föräldrapenning is taxed by, is "tax table 32 of 2027 for föräldrapenning
 * (column 5)". Each is said once, and a table that is missing as a whole not
 * for its column too.
 */
export function missingSaid(missing: readonly TaxQuestion[]): string {
  const rates = [...new Set(missing.flatMap((q) => ("home" in q ? [q.year] : [])))].sort();
  const asked = missing.flatMap((q) => ("table" in q ? [q] : []));
  const whole = new Set(asked.filter((t) => t.column === undefined).map((t) => `${t.table} of ${t.year}`));
  const tables = new Set<string>();
  for (const t of [...asked].sort((a, b) => a.year - b.year || a.table - b.table || (a.column ?? 0) - (b.column ?? 0))) {
    const table = `${t.table} of ${t.year}`;
    if (t.column === undefined) tables.add(`tax table ${table}`);
    else if (!whole.has(table)) tables.add(`tax table ${table} for föräldrapenning (column ${t.column})`);
  }
  return list([...(rates.length ? [`the tax rate of ${list(rates.map(String))}`] : []), ...tables]);
}

function list(parts: readonly string[]): string {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** What to do about something that can't be worked out. */
export interface Problem {
  /** What is wrong, as a sentence. */
  text: string;
  /** Where to put it right. */
  link?: { href: string; text: string };
  /** Whether trying once more may help, as when Skatteverket couldn't be reached. */
  retry?: boolean;
  /** The calculation's own words, where there are no plain ones for what is wrong. A screen keeps them folded away. */
  detail?: string;
}

/** What can't be worked out, as its screen names it, and whether that is several things: "The transfers" are. */
export interface Unworked {
  name: string;
  several?: boolean;
}

const FORECAST: Unworked = { name: "The forecast" };

const CURRENCY = { href: "/more/currency", text: "Exchange rates" };
const SALARIES = { href: "/money/salaries", text: "Salaries" };
const SETTINGS = { href: "/more/forecast", text: "Forecast settings" };

/** The Salary that an error is about, as pefigo names it: `salary "Harbor Design": …`. */
function salaryNamed(error: string): string {
  const name = /salary ("(?:[^"\\]|\\.)*"):/.exec(error)?.[1];
  if (name === undefined) return "A gross Salary";
  try {
    return `The gross Salary ${JSON.parse(name) as string}`;
  } catch {
    return "A gross Salary";
  }
}

/** Where the thing with a recurrence that isn't a date pattern is edited: pefigo names its row, as `salary <id>`. */
function recurrencePlace(error: string): { what: string; link: Problem["link"] } {
  const row = /(transfer template|salary|bill account) (\S+) has invalid recurrence/.exec(error);
  if (row?.[1] === "salary") return { what: "A Salary", link: { href: `/money/salaries/${row[2]}`, text: "Open the Salary" } };
  if (row?.[1] === "bill account") return { what: "A Bill account", link: { href: `/money/bills/${row[2]}`, text: "Open the Bill account" } };
  if (row) return { what: "A transfer", link: { href: `/money/transfers/${row[2]}`, text: "Open the transfer" } };
  return { what: "A transfer", link: { href: "/money/transfers", text: "Transfers" } };
}

/**
 * Why a forecast, or what else the Transfer Schedule is needed for, can't be
 * worked out, in plain words with what to do about it. `error` is pefigo's
 * own text, which is a chain of what it was doing: what is wrong is read from
 * it, and it is only passed on (`detail`) where it is none of the known ones.
 * `offline` says whether Skatteverket can't be reached now.
 */
export function problemOf(error: string, missing: readonly TaxQuestion[], offline: boolean, unworked: Unworked = FORECAST): Problem {
  const it = unworked.name.charAt(0).toLowerCase() + unworked.name.slice(1);
  const is = unworked.several ? "are" : "is";
  if (missing.length > 0 || error.includes("isn't on this device yet")) {
    const what = missing.length > 0 ? missingSaid(missing) : "a tax table";
    return offline
      ? { text: `A gross Salary needs ${what} from Skatteverket, and it isn’t on this device yet. It is fetched the next time the device is online, and ${it} ${is} worked out then.`, retry: true }
      : { text: `Fetching ${what} from Skatteverket, which a gross Salary needs. ${unworked.name} ${is} worked out when it is here.` };
  }
  const cant = `${unworked.name} can’t be worked out`;
  const rate = /no exchange rate from (\S+) to (\S+)/.exec(error);
  if (rate) return { text: `${cant}: a Bill is in ${rate[1]}, and there is no exchange rate from ${rate[1]} to ${rate[2]} yet.`, link: CURRENCY };
  if (error.includes("exchange rate")) return { text: `${cant}: a Bill is in a currency that has no exchange rate yet.`, link: CURRENCY };
  if (error.includes("no kommun and församling")) return { text: `${cant}. ${salaryNamed(error)} has no kommun and församling yet, and it is taxed by their table.`, link: SALARIES };
  if (error.includes("no tax rate found") || error.includes("no tax data")) return { text: `${cant}. ${salaryNamed(error)} can’t be taxed: Skatteverket has no tax table for its kommun and församling, neither for the year nor for the year before.`, link: SALARIES };
  if (error.includes("Forecast Settings") || error.includes("Forecast Interval") || error.includes("Forecast Start Days")) return { text: `${cant}: the days in the Forecast settings aren’t a date pattern.`, link: SETTINGS };
  if (error.includes("has invalid recurrence")) {
    const { what, link } = recurrencePlace(error);
    return { text: `${cant}. ${what} recurs on days that aren’t a date pattern.`, ...(link && { link }) };
  }
  return { text: `${cant}, because of something that is stored.`, detail: error, retry: true };
}
