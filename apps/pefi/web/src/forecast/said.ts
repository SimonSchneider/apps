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

/** What to do about a forecast that can't be worked out. */
export interface Problem {
  /** What is wrong, as a sentence. */
  text: string;
  /** Where to put it right. */
  link?: { href: string; text: string };
  /** Whether trying once more may help, as when Skatteverket couldn't be reached. */
  retry?: boolean;
}

/**
 * A forecast's failure, with what to do about it. `error` is pefigo's own
 * text, which names the entry that is wrong. `offline` says whether
 * Skatteverket can't be reached now.
 */
export function problemOf(error: string, missing: readonly TaxQuestion[], offline: boolean): Problem {
  if (missing.length > 0 || error.includes("isn't on this device yet")) {
    const what = missing.length > 0 ? missingSaid(missing) : "a tax table";
    return offline
      ? { text: `A gross Salary needs ${what} from Skatteverket, and it isn’t on this device yet. It is fetched the next time the device is online, and the forecast is worked out then.`, retry: true }
      : { text: `Fetching ${what} from Skatteverket, which a gross Salary needs. The forecast is worked out when it is here.` };
  }
  const text = `The forecast can’t be worked out: ${error}`;
  if (error.includes("exchange rate")) return { text, link: { href: "/more/currency", text: "Exchange rates" } };
  if (error.includes("Forecast Settings") || error.includes("Forecast Interval") || error.includes("Forecast Start Days")) return { text, link: { href: "/more/forecast", text: "Forecast settings" } };
  if (error.includes("no tax rate found") || error.includes("kommun")) return { text, link: { href: "/money", text: "Salaries" } };
  return { text, retry: true };
}
