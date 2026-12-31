// The Forecast page's charts as the chart wants them: the series of a
// forecast with their history, and how much of the history is in view.
// Nothing here draws, so it can be tested.
import { type Day, dayOf } from "../../../calc/day.ts";
import { type ForecastSetup, type GroupBy, TOTAL } from "../../../calc/plans/index.ts";
import { historyOf, lineOf, pointsOf } from "../../../forecast/chart.ts";
import type { Forecast } from "../../../forecast/follow.ts";
import type { Book } from "../../../model/book.ts";
import type { TimeSeries } from "../../../ui/charts/time.ts";
import { typePaint } from "../../overview/chart.ts";

/** What the one line of a forecast in total is called. pefigo calls it "total". */
export const NET_WORTH = "Net worth";

/**
 * The series of a forecast: each with what was recorded, and its mean and
 * band as far as they are worked out. An Account Type has its own color, as
 * everywhere. Accounts and the total take the chart's.
 */
export function seriesOf(book: Book, group: GroupBy, forecast: Pick<Forecast, "setup" | "points">): TimeSeries[] {
  const { setup, points } = forecast;
  if (!setup) return [];
  return setup.series.map((series) => {
    const line = lineOf(points, series.id);
    return {
      id: series.id,
      name: series.id === TOTAL ? NET_WORTH : series.name || "No name",
      ...(group === "type" && { paint: typePaint(book, series.id) }),
      history: historyOf(series),
      ...(points && line && { forecast: pointsOf(points, line) }),
    };
  });
}

/** The first day in view: as much history as the forecast is long, unless all of it is asked for. Nothing for all there is. */
export function firstDay(setup: ForecastSetup | undefined, days: number, all: boolean): Day | undefined {
  if (all || !setup || setup.start === null) return undefined;
  const from = dayOf(setup.start) - days;
  // Not later than the last recorded balance, or a short forecast would hide where it starts from.
  const first = Math.min(...setup.series.flatMap((s) => (s.history[0] ? [dayOf(s.history[0].date)] : [])));
  return from > first ? from : undefined;
}

/** The last day of a forecast that has its numbers, and the value of a series there. */
export function endOf(forecast: Pick<Forecast, "points">, id: string): { day: Day; value: number; lo?: number; hi?: number } | undefined {
  const { points } = forecast;
  const line = lineOf(points, id);
  if (!points || !line) return undefined;
  return pointsOf(points, line).at(-1);
}
