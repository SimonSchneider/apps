// The Forecast page: pefigo's forecast with its parameters, worked out on
// this device as one watches. And what pefigo's page doesn't have: a view
// with other dates for Events, and the two ways of sampling side by side.
import { useMemo } from "preact/hooks";
import { useMedia } from "platform/ui/hooks.ts";
import type { Row } from "platform/sync/store.ts";
import { navigate, useSearch } from "platform/ui/router.tsx";
import { dateOf, dayOf } from "../../../calc/day.ts";
import { parseDuration } from "../../../calc/duration.ts";
import { bounds } from "../../../calc/plans/index.ts";
import { Dates } from "../../../forecast/Dates.tsx";
import { PHONE, WIDE, datesShown, markersDrawn } from "../../../forecast/dates.ts";
import { ForecastStatus } from "../../../forecast/Status.tsx";
import type { Asked } from "../../../forecast/job.ts";
import { useForecasts } from "../../../forecast/useForecast.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { TimeChart } from "../../../ui/charts/TimeChart.tsx";
import { percent } from "../../../ui/format.ts";
import { Screen } from "../../../ui/widgets.tsx";
import { type View, addressOf, eventDates, paramsOf, viewIn } from "./address.ts";
import { Changed } from "./Changed.tsx";
import { Compare } from "./Compare.tsx";
import { RUNS, comparisonAsked } from "./compare.ts";
import { Events } from "./Events.tsx";
import { Parameters } from "./Parameters.tsx";
import { firstDay, seriesOf } from "./series.ts";

const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 48rem)") : undefined;

/** The band that the comparisons draw when the page's own is switched off. */
const USUAL_BAND = 0.8;

export function ForecastPage(_: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const search = useSearch();
  const roomy = useMedia(wide!);
  const view = useMemo(() => viewIn(search), [search]);
  const events = useMemo(() => (h ? eventDates(view, h.book) : undefined), [view, h?.book]);
  // What is asked for, in the order it is worked out: the page's own forecast, the Net Worth as planned and
  // with the Events of this view, and every run of the two ways.
  const asked = useMemo((): (Asked | undefined)[] => {
    const params = paramsOf(view, events);
    const total = { ...params, groupBy: "total" as const, quantiles: bounds(view.band > 0 ? view.band : USUAL_BAND) };
    const { events: _without, ...planned } = total;
    return [{ params }, events ? { params: planned } : undefined, events ? { params: total } : undefined, ...(view.compare ? comparisonAsked(total) : Array.from({ length: RUNS * 2 }, () => undefined))];
  }, [view, events]);
  const forecasts = useForecasts(asked);
  if (!h) return null;
  const [forecast, planned, changed, ...runs] = forecasts as [(typeof forecasts)[number], (typeof forecasts)[number], (typeof forecasts)[number], ...typeof forecasts];
  const change = (next: View) => navigate(addressOf(next), { replace: true });
  const { setup } = forecast;
  const currency = h.book.economy.currency || undefined;
  const series = seriesOf(h.book, view.group, forecast);
  const from = firstDay(setup, parseDuration(view.duration), view.history === "all");
  const first = from ?? Math.min(...series.flatMap((s) => (s.history[0] ? [s.history[0].day] : [])), h.today);
  const last = setup ? dayOf(setup.max) : h.today;
  // The Events that this view moves or counts are what it is about, so they are marked before the others.
  const moved = events ? h.book.event.flatMap((event) => (events[event.id] ? [{ date: events[event.id]!, name: event.name }] : [])) : [];
  const dates = setup ? datesShown(h.book, setup.marklines, h.today, first, last, roomy ? WIDE : PHONE, moved) : [];
  const markers = markersDrawn(dates, h.today);
  const bandLabel = view.band > 0 ? `${percent(view.band, 1)} of outcomes` : undefined;
  const usualBand = `${percent(view.band > 0 ? view.band : USUAL_BAND, 1)} of outcomes`;
  // The one Event that a link from its page asks about, by its name.
  const only = events && Object.keys(events).length === 1 ? h.book.event.find((event) => event.id in events) : undefined;
  const counted = only && events![only.id] !== null;
  const title = only ? `${counted ? "With" : "Without"} ${only.name || "the Event"}, and as planned` : "This view, and as planned";
  return (
    <Screen title="Forecast" back="/future" roomy>
      <div class="forecast-page">
        <div class="forecast-main">
          <section class="card forecast-chart" aria-label="Forecast">
            {setup && setup.start === null ? (
              <p class="empty">There is nothing to forecast yet: a forecast starts from the latest recorded balance, and no account has one.</p>
            ) : !setup ? (
              // Before the first answer there is nothing to draw: the room is kept, so that the page doesn't jump when it comes.
              forecast.error === undefined && <div class="forecast-wait" />
            ) : (
              <div class={forecast.again ? "forecast-again" : undefined}>
                <TimeChart label="Forecast" mode="lines" series={series} today={h.today} from={from} markers={markers} bandLabel={bandLabel} currency={currency} />
              </div>
            )}
            <ForecastStatus forecast={forecast} />
            <Dates dates={dates} today={dateOf(h.today)} />
          </section>
          {events && <Changed title={title} name={only ? `${counted ? "With" : "Without"} ${only.name || "the Event"}` : "In this view"} short={only ? (counted ? "With it" : "Without") : "This view"} currency={currency} planned={planned} changed={changed} today={h.today} from={from} markers={markers} bandLabel={usualBand} />}
        </div>
        <div class="forecast-side">
          <Parameters view={view} onChange={change} />
          <Events book={h.book} view={view} changed={events !== undefined} onChange={change} />
        </div>
        <Compare on={view.compare} onSwitch={(compare) => change({ ...view, compare })} forecasts={runs} samples={view.samples} today={h.today} from={from} bandLabel={usualBand} currency={currency} />
      </div>
    </Screen>
  );
}
