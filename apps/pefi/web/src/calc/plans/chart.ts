/**
 * A forecast as its chart needs it: what to run, the series with their
 * history, the date lines and where the chart ends (pefigo's chart.go and
 * dashboard_forecast.go).
 */
import { type Day, dateOf, dayOf } from "../day.ts";
import type { ForecastInput, Mode, SeriesInput } from "../engine/types.ts";
import { patternError } from "../pattern.ts";
import { type Value, add, fixed, mean, quantiles as quantilesOf } from "../uncertain.ts";
import { NO_COLOR } from "./budget.ts";
import { goConfigOnDemand } from "./config.ts";
import { UNCATEGORIZED } from "./dashboard.ts";
import { type Loaded, forecastInput, loadForecast } from "./forecast.ts";
import { settingsError } from "./given.ts";
import { historyOf, totalHistory } from "./history.ts";
import type { Household } from "./household.ts";
import type { PlacedEvent, Placements } from "./place.ts";
import { startupHistory } from "./startups.ts";
import { compareNumber } from "./text.ts";

export type GroupBy = "none" | "type" | "total";

/** The ID of the one series of a forecast in total. */
export const TOTAL = "total";

/** Where Events are placed other than in the Baseline, by their IDs: a date, or null for left out. */
export type EventDates = Readonly<Record<string, string | null>>;

/** What to forecast. All of it is plain data. What isn't given is as pefigo's chart page has it. */
export interface ForecastParams {
  /** How many days the forecast runs from the Forecast Start. 365 when neither this nor through is given. */
  readonly duration?: number;
  /** The last day of the forecast, in place of duration. The forecast is empty when it is on or before the Forecast Start. */
  readonly through?: string;
  /** The date pattern of the days with a point. *-*-28 when it isn't given. */
  readonly interval?: string;
  /** One series for each account, each Account Type, or one in total. "type" when it isn't given. */
  readonly groupBy?: GroupBy;
  /** The shares of outcomes to report the bounds of, each from 0 to 1. [0.1, 0.9], the bounds of the middle 80 %, when it isn't given. [] for only means. */
  readonly quantiles?: readonly number[];
  /** Other dates for Events than the Baseline's. */
  readonly events?: EventDates;
  /** "paths" when it isn't given. */
  readonly mode?: Mode;
  /** 2000 when it isn't given. */
  readonly samples?: number;
  /** 0 when it isn't given. */
  readonly seed?: number;
}

/** The two shares that bound the middle share of outcomes: 0.8 gives 0.1 and 0.9. */
export function bounds(share: number): [number, number] {
  return [(1 - share) / 2, (1 + share) / 2];
}

/** A point of a series before the forecast: a recorded balance. */
export interface HistoryPoint {
  date: string;
  balance: number;
  /** Its value at each of the quantiles asked for. Of what was recorded as one number, that number. */
  quantiles: number[];
}

export interface ForecastSeries {
  /** An account's or an Account Type's ID, "" for Uncategorized, or "total". */
  id: string;
  name: string;
  /** "" for none. */
  color: string;
  /** The accounts it adds up, in order. */
  accountIds: string[];
  history: HistoryPoint[];
}

/** A date line of a forecast chart. */
export interface Markline {
  date: string;
  /** "" for none. */
  color: string;
  name: string;
  /** Whether it is labelled below the chart, as an Event's is. */
  bottom: boolean;
}

/** What a forecast chart shows before any point is worked out. */
export interface ForecastSetup {
  /** The Forecast Start. null without a recorded balance: then there is no forecast. */
  start: string | null;
  /** Where the chart ends: the day after the forecast's last day. Without a forecast, the last date line. */
  max: string;
  series: ForecastSeries[];
  /** Today, the Special Dates and the placed Events, by date. */
  marklines: Markline[];
}

export interface Prepared {
  setup: ForecastSetup;
  /** What the engine runs. It has no days when there is nothing to run: without a Forecast Start, or when the forecast ends on or before it. */
  input: ForecastInput;
  mode: Mode;
  samples: number;
  seed: number;
  series: SeriesInput[];
  quantiles: readonly number[];
}

export const EVENT_COLOR = "#7c3aed";

/** pefigo's dateLines: today, every Special Date and every placed Event at the date it is placed at, by date. */
export function marklines(h: Household, events: readonly PlacedEvent[]): Markline[] {
  const lines: { day: Day; line: Markline }[] = [{ day: h.today, line: { date: dateOf(h.today), color: "", name: "Today", bottom: false } }];
  for (const s of h.stored.specialDates) lines.push({ day: dayOf(s.date), line: { date: s.date, color: s.color, name: s.name, bottom: false } });
  for (const e of events) lines.push({ day: e.day, line: { date: dateOf(e.day), color: EVENT_COLOR, name: e.name, bottom: true } });
  return lines.sort((a, b) => compareNumber(a.day, b.day)).map((l) => l.line);
}

interface Group {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly accountIds: string[];
}

/** pefigo's forecastGroups: every Account Type with an account and Uncategorized last, every account, or their total. */
function groupsOf(h: Household, f: Loaded, groupBy: GroupBy): Group[] {
  const accounts = f.plans.accounts;
  if (groupBy === "total") return [{ id: TOTAL, name: "total", color: "", accountIds: accounts.map((a) => a.id) }];
  if (groupBy === "none") return accounts.map((a) => ({ id: a.id, name: a.name, color: "", accountIds: [a.id] }));
  const types = [...h.stored.accountTypes.map((t) => ({ id: t.id, name: t.name, color: t.color })), { id: "", name: UNCATEGORIZED, color: NO_COLOR }];
  const known = new Set(types.map((t) => t.id));
  const byType = new Map<string, string[]>();
  for (const account of accounts) {
    const typeId = known.has(account.typeId) ? account.typeId : "";
    const ids = byType.get(typeId);
    if (ids === undefined) byType.set(typeId, [account.id]);
    else ids.push(account.id);
  }
  return types.filter((t) => byType.has(t.id)).map((t) => ({ ...t, accountIds: byType.get(t.id)! }));
}

/** A point of history: the mean, and each quantile asked for. */
function point(day: Day, balance: Value, shares: readonly number[]): HistoryPoint {
  const at = shares.length === 0 ? undefined : quantilesOf(balance);
  return { date: dateOf(day), balance: mean(balance), quantiles: shares.map((p) => at!(p)) };
}

/** What each series shows before its points. By account: its own recorded balances, or a Startup Share account's worth on the days it changed. Otherwise the Balance History. */
function histories(h: Household, f: Loaded, groupBy: GroupBy, groups: readonly Group[], shares: readonly number[]): HistoryPoint[][] {
  if (groupBy !== "none") {
    const history = historyOf(h);
    const points = groupBy === "total" ? new Map([[TOTAL, totalHistory(history)]]) : history;
    return groups.map((g) => (points.get(g.id) ?? []).map((p) => point(p.day, fixed(p.balance), shares)));
  }
  // The balances of one day are added up without drawing anything: an account has one a day.
  const config = goConfigOnDemand(0, 1);
  return groups.map((g) => {
    const byDay = new Map<Day, Value>();
    for (const id of g.accountIds) {
      const startup = f.plans.startups.get(id);
      const own = startup === undefined ? (f.balances.get(id) ?? []) : startupHistory(startup, f.start).map((p) => ({ day: p.day, balance: fixed(p.balance) }));
      for (const b of own) {
        const sum = byDay.get(b.day);
        byDay.set(b.day, sum === undefined ? b.balance : add(config, sum, b.balance));
      }
    }
    return [...byDay.keys()].sort((a, b) => a - b).map((day) => point(day, byDay.get(day)!, shares));
  });
}

/**
 * pefigo's RunPrediction up to where the forecast runs: what to run and what
 * the chart shows before it. It throws for an interval that isn't a date
 * pattern, and where the forecast can't be loaded.
 */
export function prepareForecast(h: Household, params: ForecastParams = {}): Prepared {
  const interval = params.interval === undefined || params.interval === "" ? "*-*-28" : params.interval;
  const groupBy = params.groupBy ?? "type";
  const shares = params.quantiles ?? bounds(0.8);
  const error = patternError("forecast interval", interval);
  if (error !== undefined) throw new Error(error);
  if (groupBy !== "none" && groupBy !== "type" && groupBy !== "total") throw new Error(`group by must be one of none, type, total`);
  let placements: Record<string, Day | null> | undefined;
  if (params.events !== undefined) {
    placements = {};
    for (const [id, date] of Object.entries(params.events)) placements[id] = date === null ? null : dayOf(date);
  }
  let f: Loaded;
  try {
    f = loadForecast(h, placements as Placements | undefined);
  } catch (err) {
    throw new Error(`loading the Forecast: ${(err as Error).message}`);
  }
  const groups = groupsOf(h, f, groupBy);
  // The forecast runs from the Forecast Start up to, but not on, end.
  let end = 0;
  if (f.start !== undefined) {
    if (params.through === undefined) end = f.start + (params.duration ?? 365);
    else end = dayOf(params.through) > f.start ? dayOf(params.through) + 1 : f.start;
  }
  const lines = marklines(h, f.plans.events);
  const history = histories(h, f, groupBy, groups, shares);
  const start = f.start ?? 0;
  const input = forecastInput(f, start, Math.max(start, end), interval);
  return {
    setup: {
      start: f.start === undefined ? null : dateOf(f.start),
      max: f.start === undefined ? lines.at(-1)!.date : dateOf(end),
      series: groups.map((g, i) => ({ id: g.id, name: g.name, color: g.color, accountIds: g.accountIds, history: history[i]! })),
      marklines: lines,
    },
    input,
    mode: params.mode ?? "paths",
    samples: params.samples ?? 2000,
    seed: params.seed ?? 0,
    series: groups.map((g) => ({ id: g.id, accountIds: g.accountIds })),
    quantiles: shares,
  };
}

/**
 * The Dashboard Forecast's parameters, from the Forecast Settings: through
 * the last Special Date, by Account Type, without bounds. undefined without
 * a Special Date, which leaves the Dashboard Forecast empty. It throws for
 * settings it can't be run with.
 */
export function dashboardForecastParams(h: Household): ForecastParams | undefined {
  const special = h.stored.specialDates;
  if (special.length === 0) return undefined;
  let last = special[0]!.date;
  for (const s of special) if (dayOf(s.date) > dayOf(last)) last = s.date;
  const error = settingsError(h.settings);
  if (error !== undefined) throw new Error(`the stored Forecast Settings: ${error}`);
  return { through: last, samples: h.settings.samples, quantiles: [], interval: h.settings.interval, groupBy: "type" };
}

export interface DashboardForecast {
  /** A series for every Account Type, by name, and Uncategorized last, that has Balance History or gets forecast points, with its Balance History. */
  series: { id: string; name: string; color: string; history: { date: string; balance: number }[] }[];
  /** Today, the Special Dates and the planned Events, by date. */
  marklines: Markline[];
}

/** What the dashboard's forecast chart starts from (pefigo's GetDashboardForecastHistory). */
export function dashboardForecast(h: Household): DashboardForecast {
  const history = historyOf(h);
  const baseline = h.baseline();
  const startups = baseline.startupAccounts;
  // With a forecast, every account of the Baseline gets points, and so its Account Type.
  const projected = new Set<string>();
  if (h.stored.balances.some((b) => !startups.has(b.accountId))) for (const a of baseline.accounts) projected.add(a.typeId);
  const series: DashboardForecast["series"] = [];
  for (const type of [...h.stored.accountTypes.map((t) => ({ id: t.id, name: t.name, color: t.color })), { id: "", name: UNCATEGORIZED, color: NO_COLOR }]) {
    const points = history.get(type.id);
    if (points === undefined && !projected.has(type.id)) continue;
    series.push({ ...type, history: (points ?? []).map((p) => ({ date: dateOf(p.day), balance: p.balance })) });
  }
  return { series, marklines: marklines(h, baseline.events) };
}
