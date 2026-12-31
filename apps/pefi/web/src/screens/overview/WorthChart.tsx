// The Overview's one chart: what every Account Type held, continuing into
// what the forecast expects, with the band around the Net Worth, today, and
// the Special Dates and Events.
import { useMemo } from "preact/hooks";
import { useMedia } from "platform/ui/hooks.ts";
import { navigate, useSearch } from "platform/ui/router.tsx";
import { dateOf, dayOf } from "../../calc/day.ts";
import { type Household, dashboardForecast } from "../../calc/plans/index.ts";
import { Dates } from "../../forecast/Dates.tsx";
import { PHONE, WIDE, datesShown, markersDrawn } from "../../forecast/dates.ts";
import { ForecastStatus, ProblemNote } from "../../forecast/Status.tsx";
import { useForecast } from "../../forecast/useForecast.ts";
import { TimeChart } from "../../ui/charts/TimeChart.tsx";
import { shortDate } from "../../ui/format.ts";
import { BAND, RANGES, lastDay, overviewForecast, rangeIn, worthBand, worthSeries } from "./chart.ts";

// The Event pages ask for the same forecast, to share its run.
export { BAND, overviewForecast } from "./chart.ts";

const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 48rem)") : undefined;

export function WorthChart({ h }: { h: Household }) {
  const search = useSearch();
  const range = rangeIn(search);
  const roomy = useMedia(wide!);
  const wanted = useMemo(() => overviewForecast(h), [h]);
  const forecast = useForecast(wanted && "asked" in wanted ? wanted.asked : undefined);
  const dashboard = useMemo(() => dashboardForecast(h), [h]);
  const { points } = forecast;
  const series = useMemo(() => worthSeries(h.book, dashboard, points), [h.book, dashboard, points]);
  const total = useMemo(() => worthBand(points), [points]);
  const first = Math.min(...series.flatMap((s) => (s.history[0] ? [s.history[0].day] : [])), h.today);
  // The forecast runs to the last Special Date, and its last point is the last one of the Forecast Interval before it.
  const end = wanted && "asked" in wanted && points && points.reported > 0 ? dayOf(wanted.through) : undefined;
  const to = lastDay(range, h.today, end);
  const last = to ?? Math.max(...series.flatMap((s) => (s.history.length ? [s.history.at(-1)!.day] : [])), h.today);
  const dates = useMemo(() => datesShown(h.book, dashboard.marklines, h.today, first, last, roomy ? WIDE : PHONE), [h.book, dashboard, h.today, first, last, roomy]);
  const markers = useMemo(() => markersDrawn(dates, h.today), [dates, h.today]);
  const choose = (id: string) => navigate(id === RANGES[0].id ? "/" : `/?range=${id}`, { replace: true });
  return (
    <section class="card overview-chart" aria-label="Net worth over time">
      <div class="overview-chart-head">
        <h2>Over time</h2>
        {end !== undefined && (
          <div class="views" role="group" aria-label="How far ahead">
            {RANGES.map((r) => (
              <button key={r.id} type="button" aria-pressed={r === range} aria-label={r.label} onClick={() => choose(r.id)}>
                {r.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div class={forecast.again ? "forecast-again" : undefined}>
        <TimeChart label="Net worth by account type, over time" series={series} total={total} totalLabel="Net worth" bandLabel={`${BAND * 100} % of outcomes`} markers={markers} today={h.today} to={to ?? last} currency={h.book.economy.currency || undefined} />
      </div>
      {wanted && "problem" in wanted ? <ProblemNote problem={wanted.problem} /> : <ForecastStatus forecast={forecast} done={wanted ? `Forecast to ${shortDate(wanted.through)}` : undefined} />}
      <Dates dates={dates} today={dateOf(h.today)} />
    </section>
  );
}
