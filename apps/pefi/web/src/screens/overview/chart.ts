// What the Overview's chart is given: the Account Types with their history
// and forecast, and how far ahead it looks (forecast/dates.ts says which
// dates it marks). Nothing here draws, so it can be tested.
import { type Day, dayOf, fromParts, parts } from "../../calc/day.ts";
import { type DashboardForecast, type Household, dashboardForecastParams, forecastStart } from "../../calc/plans/index.ts";
import { lineOf, pointsOf } from "../../forecast/chart.ts";
import type { Asked, Points } from "../../forecast/job.ts";
import type { Problem } from "../../forecast/said.ts";
import type { Book } from "../../model/book.ts";
import { answer } from "../../model/households.ts";
import { type Paint, paint } from "../../ui/charts/colors.ts";
import type { Point } from "../../ui/charts/points.ts";
import type { TimeSeries } from "../../ui/charts/time.ts";
import { paintOf } from "../../ui/fields/plain.ts";
import { shortDate } from "../../ui/format.ts";
import { UNCATEGORIZED_COLOR } from "../balances/order.ts";

/** The paint of an Account Type by its ID, as every screen has it. "" is the accounts without one, in pefigo's grey. */
export function typePaint(book: Book, typeId: string): Paint {
  const type = book.accountType.find((t) => t.id === typeId);
  return type ? paintOf(book.accountType, type) : paint(0, UNCATEGORIZED_COLOR);
}

/** The chart's series: every Account Type with its Balance History, and its forecast as far as there is one. */
export function worthSeries(book: Book, dashboard: DashboardForecast, points: Points | undefined): TimeSeries[] {
  return dashboard.series.map((series) => {
    const line = lineOf(points, series.id);
    return {
      id: series.id,
      name: series.name,
      paint: typePaint(book, series.id),
      history: series.history.map((p) => ({ day: dayOf(p.date), value: p.balance })),
      ...(points && line && { forecast: pointsOf(points, line) }),
    };
  });
}

/** The forecast of the Net Worth with its band, if the forecast has one. */
export function worthBand(points: Points | undefined): Point[] | undefined {
  return points?.sum ? pointsOf(points, points.sum) : undefined;
}

/** How far ahead the chart looks: 10, 20 or 30 years from today, or all there is, as pefigo's dashboard offers it, and 5 years. */
export const RANGES = [
  { id: "5", years: 5, name: "5 y", label: "5 years ahead" },
  { id: "10", years: 10, name: "10 y", label: "10 years ahead" },
  { id: "20", years: 20, name: "20 y", label: "20 years ahead" },
  { id: "30", years: 30, name: "30 y", label: "30 years ahead" },
  { id: "max", years: undefined, name: "All", label: "All of the forecast" },
] as const;

export type Range = (typeof RANGES)[number];

/** The range without one in the address: five years, where pefigo had ten. */
export const DEFAULT_RANGE: Range = RANGES[0];

/** The range that the address asks for. */
export function rangeIn(search: string): Range {
  const asked = new URLSearchParams(search).get("range");
  return RANGES.find((range) => range.id === asked) ?? DEFAULT_RANGE;
}

/**
 * The last day the chart shows: so many years from today, on the same date,
 * or the day the forecast runs to if that comes first or all is asked for.
 * Nothing while there is no forecast, and then the chart ends with the history.
 */
export function lastDay(range: Range, today: Day, end: Day | undefined): Day | undefined {
  if (range.years === undefined || end === undefined) return end;
  const { year, month, day } = parts(today);
  return Math.min(end, fromParts(year + range.years, month, day));
}

/** The share of outcomes that the band around the Net Worth holds. */
export const BAND = 0.8;

/**
 * What the Overview asks of the forecast: pefigo's Dashboard Forecast, to the
 * last Special Date with the Forecast Settings, and the band of its sum. Or
 * why there is none to ask for.
 */
export function overviewForecast(h: Household): { asked: Asked; through: string } | { problem: Problem } | undefined {
  const params = answer(() => dashboardForecastParams(h));
  if (params.error !== undefined) return { problem: { text: `The forecast can’t be worked out with ${params.error}`, link: { href: "/more/forecast", text: "Forecast settings" } } };
  if (params.value === undefined) return { problem: { text: "The forecast here runs to your last Special Date, and there is none yet.", link: { href: "/more/special-dates", text: "Add a Special Date" } } };
  const start = answer(() => forecastStart(h));
  // Without a balance there is nothing to forecast, which the screen says in its own place.
  if (start.error !== undefined || start.value === null) return undefined;
  const through = params.value.through!;
  if (dayOf(through) <= dayOf(start.value)) {
    const name = h.book.specialDate.find((s) => s.date === through)?.name;
    return { problem: { text: `The forecast runs to your last Special Date, and ${name ? `${name} on ${shortDate(through)}` : shortDate(through)} isn’t after the latest balances.`, link: { href: "/more/special-dates", text: "Add a later one" } } };
  }
  return { asked: { params: params.value, band: BAND }, through };
}
