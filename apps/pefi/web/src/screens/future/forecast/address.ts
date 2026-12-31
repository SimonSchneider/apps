// What the Forecast page shows is in its address, so that a view can be
// loaded again and passed on: pefigo's parameters, which Events are placed
// otherwise for this view, and whether the two ways of sampling are compared.
// Nothing here draws, so it can be tested.
import { dateOf, dayOf } from "../../../calc/day.ts";
import { parseDuration } from "../../../calc/duration.ts";
import { type EventDates, type ForecastParams, type GroupBy, bounds } from "../../../calc/plans/index.ts";
import { patternError } from "../../../calc/pattern.ts";
import type { Book } from "../../../model/book.ts";

export const PATH = "/future/forecast";

/** How much of the history the chart shows before the forecast. */
export type History = "same" | "all";

export interface View {
  group: GroupBy;
  /** As typed: 1y, 6m, 1y6m. */
  duration: string;
  samples: number;
  /** The share of outcomes inside the band, from 0 to 1. 0 for no band. */
  band: number;
  /** The date pattern of the days with a point. */
  interval: string;
  history: History;
  /** Whether the two ways of sampling are worked out next to each other. */
  compare: boolean;
  /** Events counted as planned on their own date, by ID. */
  with: string[];
  /** Events left out, by ID. */
  without: string[];
  /** Events on another date, by ID. */
  at: Record<string, string>;
}

/** pefigo's defaults of the page: a year, 2,000 samples, the middle 80 %, the 28th of every month, by Account Type. */
export const DEFAULTS: View = { group: "type", duration: "1y", samples: 2000, band: 0.8, interval: "*-*-28", history: "same", compare: false, with: [], without: [], at: {} };

export const MIN_SAMPLES = 1;
/** As many as the Forecast Settings take. */
export const MAX_SAMPLES = 100_000;

const DATE = /^[1-9]\d{3}-\d\d-\d\d$/;
const isDate = (text: string): boolean => DATE.test(text) && dateOf(dayOf(text)) === text;

/** Why a duration can't be forecast, or nothing: it has to be one, of at least a day. */
export function durationError(text: string): string | undefined {
  let days: number;
  try {
    days = parseDuration(text.trim());
  } catch {
    return "That isn’t a duration. Type one such as 1y, 6m or 1y6m: y for years, m for months of 30 days, w for weeks and d for days.";
  }
  return days >= 1 ? undefined : "A forecast runs for at least a day.";
}

/** The view an address asks for. What is missing or can't be read has pefigo's default. */
export function viewIn(search: string): View {
  const q = new URLSearchParams(search);
  const group = q.get("group");
  const duration = q.get("duration")?.trim() ?? "";
  const samples = Number(q.get("samples") ?? NaN);
  const band = Number(q.get("band") ?? NaN);
  const interval = q.get("interval") ?? "";
  const at: Record<string, string> = {};
  for (const moved of q.getAll("at")) {
    const dot = moved.lastIndexOf(".");
    if (dot > 0 && isDate(moved.slice(dot + 1))) at[moved.slice(0, dot)] = moved.slice(dot + 1);
  }
  return {
    group: group === "none" || group === "total" ? group : DEFAULTS.group,
    duration: duration !== "" && durationError(duration) === undefined ? duration : DEFAULTS.duration,
    samples: Number.isInteger(samples) && samples >= MIN_SAMPLES && samples <= MAX_SAMPLES ? samples : DEFAULTS.samples,
    band: band >= 0 && band <= 1 ? band : DEFAULTS.band,
    interval: interval !== "" && patternError("interval", interval) === undefined ? interval : DEFAULTS.interval,
    history: q.get("history") === "all" ? "all" : "same",
    compare: q.get("compare") === "1",
    with: [...new Set(q.getAll("with"))].filter((id) => !(id in at)),
    without: [...new Set(q.getAll("without"))].filter((id) => !(id in at) && !q.getAll("with").includes(id)),
    at,
  };
}

/** The address of a view: only what isn't the default is in it. */
export function addressOf(view: View): string {
  const q = new URLSearchParams();
  if (view.group !== DEFAULTS.group) q.set("group", view.group);
  if (view.duration !== DEFAULTS.duration) q.set("duration", view.duration);
  if (view.samples !== DEFAULTS.samples) q.set("samples", String(view.samples));
  if (view.band !== DEFAULTS.band) q.set("band", String(view.band));
  if (view.interval !== DEFAULTS.interval) q.set("interval", view.interval);
  if (view.history !== DEFAULTS.history) q.set("history", view.history);
  if (view.compare) q.set("compare", "1");
  for (const id of view.with) q.append("with", id);
  for (const id of view.without) q.append("without", id);
  for (const [id, date] of Object.entries(view.at)) q.append("at", `${id}.${date}`);
  const text = q.toString();
  return text === "" ? PATH : `${PATH}?${text}`;
}

/** How one Event is placed in a view. */
export type Placing = { how: "stored" } | { how: "in" } | { how: "out" } | { how: "at"; date: string };

export function placingOf(view: View, eventId: string): Placing {
  const date = view.at[eventId];
  if (date !== undefined) return { how: "at", date };
  if (view.with.includes(eventId)) return { how: "in" };
  if (view.without.includes(eventId)) return { how: "out" };
  return { how: "stored" };
}

/** The view with one Event placed another way. */
export function placed(view: View, eventId: string, placing: Placing): View {
  const at = Object.fromEntries(Object.entries(view.at).filter(([id]) => id !== eventId));
  const next = { ...view, with: view.with.filter((id) => id !== eventId), without: view.without.filter((id) => id !== eventId), at };
  if (placing.how === "in") next.with = [...next.with, eventId];
  else if (placing.how === "out") next.without = [...next.without, eventId];
  else if (placing.how === "at") next.at = { ...at, [eventId]: placing.date };
  return next;
}

/**
 * The dates of the Events that a view places otherwise than the Baseline,
 * for the forecast's `events`. An Event that isn't there, or is placed as the
 * Baseline has it anyway, changes nothing: without any that does, there is
 * nothing to say, and the forecast is the Baseline's own.
 */
export function eventDates(view: View, book: Book): EventDates | undefined {
  const dates: Record<string, string | null> = {};
  for (const event of book.event) {
    const placing = placingOf(view, event.id);
    if (placing.how === "at" && (event.unplanned || placing.date !== event.date)) dates[event.id] = placing.date;
    else if (placing.how === "in" && event.unplanned && isDate(event.date)) dates[event.id] = event.date;
    else if (placing.how === "out" && !event.unplanned) dates[event.id] = null;
  }
  return Object.keys(dates).length > 0 ? dates : undefined;
}

/** What the engine is asked for a view. `events` are those of `eventDates`. */
export function paramsOf(view: View, events: EventDates | undefined): ForecastParams {
  return {
    duration: parseDuration(view.duration),
    interval: view.interval,
    groupBy: view.group,
    samples: view.samples,
    // pefigo's page draws no band at 0.
    quantiles: view.band > 0 ? bounds(view.band) : [],
    ...(events && { events }),
  };
}
