// What the Events of this view change: the Net Worth with them and as
// planned, in one chart, and the difference at the end.
import type { Day } from "../../../calc/day.ts";
import { TOTAL } from "../../../calc/plans/index.ts";
import { dateOf } from "../../../calc/day.ts";
import { historyOf, lineOf, pointsOf } from "../../../forecast/chart.ts";
import type { Forecast } from "../../../forecast/follow.ts";
import { ForecastStatus } from "../../../forecast/Status.tsx";
import { TimeChart, type Marker, type TimeSeries } from "../../../ui/charts/TimeChart.tsx";
import { amount, shortDate, signedAmount } from "../../../ui/format.ts";
import { endOf } from "./series.ts";

function line(id: string, name: string, forecast: Forecast): TimeSeries[] {
  const { setup, points } = forecast;
  const series = setup?.series.find((s) => s.id === TOTAL);
  const worked = lineOf(points, TOTAL);
  if (!series) return [];
  return [{ id, name, history: historyOf(series), ...(points && worked && { forecast: pointsOf(points, worked) }) }];
}

export function Changed(props: { title: string; /** What the view is called next to "As planned". */ name: string; /** The same in a word or two, for the chart. */ short: string; currency: string | undefined; planned: Forecast; changed: Forecast; today: Day; from: Day | undefined; markers: readonly Marker[]; bandLabel: string | undefined }) {
  const { planned, changed } = props;
  const series = [...line("planned", "Planned", planned), ...line("view", props.short, changed)];
  const [a, b] = [endOf(planned, TOTAL), endOf(changed, TOTAL)];
  const done = !planned.running && !changed.running && a !== undefined && b !== undefined && a.day === b.day;
  return (
    <section class="card forecast-changed" aria-label={props.title}>
      <h2>{props.title}</h2>
      <div class={planned.again || changed.again ? "forecast-again" : undefined}>
        <TimeChart label={`${props.title}: the Net Worth both ways`} mode="lines" series={series} today={props.today} from={props.from} markers={props.markers} bandLabel={props.bandLabel} currency={props.currency} />
      </div>
      {done && (
        <dl class="facts forecast-facts">
          <dt>As planned, on {shortDate(dateOf(a.day))}</dt>
          <dd class="amount">{amount(a.value, props.currency)}</dd>
          <dt>{props.name}</dt>
          <dd class="amount">{amount(b.value, props.currency)}</dd>
          <dt>The difference</dt>
          <dd class="amount">{signedAmount(b.value - a.value, props.currency)}</dd>
        </dl>
      )}
      <ForecastStatus forecast={changed.error !== undefined || changed.running ? changed : planned} />
    </section>
  );
}
