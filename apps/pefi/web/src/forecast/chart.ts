// A forecast as the charts draw it: points with a day, a value and the
// bounds of a band.
import { dayOf } from "../calc/day.ts";
import type { ForecastSeries, Markline } from "../calc/plans/index.ts";
import type { Book } from "../model/book.ts";
import { paintOf } from "../ui/fields/plain.ts";
import type { Point } from "../ui/charts/points.ts";
import type { Line, Points } from "./job.ts";

/** The recorded balances of a series. */
export function historyOf(series: Pick<ForecastSeries, "history">): Point[] {
  return series.history.map((p) => ({ day: dayOf(p.date), value: p.balance }));
}

/**
 * A line of a forecast as points: the mean, and a band between its first and
 * its last quantile if it has any. Only the days that are worked out, which
 * is not all of them while pefigo's way of sampling runs.
 */
export function pointsOf(points: Points, line: Line): Point[] {
  const [lo, hi] = [line.quantiles[0], line.quantiles.at(-1)];
  const out: Point[] = [];
  for (let i = 0; i < points.reported; i++) {
    const value = line.mean[i]!;
    if (!Number.isFinite(value)) continue;
    out.push(lo && hi && lo !== hi ? { day: points.days[i]!, value, lo: lo[i]!, hi: hi[i]! } : { day: points.days[i]!, value });
  }
  return out;
}

/** The line of a series, by its ID. */
export function lineOf(points: Points | undefined, id: string): Line | undefined {
  return points?.series.find((line) => line.id === id);
}

/** Whether a date line is the one of today, which pefigo has among them. The chart draws its own. */
export const isToday = (line: Markline, today: string): boolean => line.date === today && line.name === "Today" && line.color === "" && !line.bottom;

/**
 * The color of a date line: an Event's is pefigo's violet, and a Special
 * Date's the one it has everywhere (`paintOf`), also when none was chosen
 * for it.
 */
export function lineColor(book: Book, line: Markline): string {
  if (line.bottom) return line.color;
  const special = book.specialDate.find((s) => s.date === line.date && s.name === line.name);
  return special ? paintOf(book.specialDate, special).color : line.color;
}
