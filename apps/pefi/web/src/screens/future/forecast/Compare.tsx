// The two ways of sampling next to each other, for the owner to judge: pefi
// follows each sample as one future, and pefigo draws every sample again
// each day. The same forecast is worked out several times each way, and the
// chart and the table show how much the result moves from run to run.
import type { Day } from "../../../calc/day.ts";
import { dateOf } from "../../../calc/day.ts";
import { TOTAL } from "../../../calc/plans/index.ts";
import { historyOf, lineOf, pointsOf } from "../../../forecast/chart.ts";
import type { Forecast } from "../../../forecast/follow.ts";
import { ProblemNote } from "../../../forecast/Status.tsx";
import { problemOf, took } from "../../../forecast/said.ts";
import { TimeChart, type TimeSeries } from "../../../ui/charts/TimeChart.tsx";
import { Switch } from "../../../ui/fields/index.ts";
import { amount, amountRange, num, percent, shortDate } from "../../../ui/format.ts";
import { type Compared, RUNS, compared } from "./compare.ts";

const worked = (run: Forecast) => {
  const line = lineOf(run.points, TOTAL);
  return run.points && line ? pointsOf(run.points, line) : [];
};

function seriesOf(c: Compared): TimeSeries[] {
  const first = c.runs[0];
  const total = first?.setup?.series.find((s) => s.id === TOTAL);
  if (!first || !total) return [];
  // The other runs are drawn once they are whole: a line that grows day by day next to finished ones would look like a result.
  const others = c.runs.slice(1).filter((run) => run.points?.done && !run.again).map(worked);
  return [{ id: c.way.mode, name: c.way.short, history: historyOf(total), forecast: worked(first), others }];
}

export function Compare(props: { on: boolean; onSwitch: (on: boolean) => void; forecasts: readonly Forecast[]; samples: number; today: Day; from: Day | undefined; bandLabel: string | undefined; currency: string | undefined }) {
  const { currency } = props;
  const ways = props.on ? compared(props.forecasts) : [];
  const finished = ways.reduce((sum, c) => sum + c.finished, 0);
  const of = RUNS * 2;
  const failed = props.forecasts.find((run) => run.error !== undefined);
  const again = props.forecasts.some((run) => run.again);
  const end = ways.map((c) => c.first?.day).find((day) => day !== undefined);
  const same = finished === of && ways.every((c) => c.spread?.deviation === 0);
  // What differs is in the forecast, so the chart is about that: a little of the history, and the amounts that the runs reach.
  const days = props.forecasts.find((run) => run.points && run.points.days.length > 0)?.points?.days;
  const from = days ? Math.max(props.from ?? -Infinity, days[0]! - (days.at(-1)! - days[0]!) / 6) : props.from;
  return (
    <section class="card forecast-compare" aria-label="The two ways of sampling">
      <h2>The two ways of sampling</h2>
      <p>
        A forecast with uncertain values is made of samples. pefi follows <strong>each sample as one future</strong>, from the first day to the last. pefigo <strong>draws every sample again each day</strong>, from the samples of the day before.
      </p>
      <Switch label="Work both out" hint={`The same forecast in total, ${RUNS} times each way, with other random numbers every time. Redrawing is the slow one.`} value={props.on} onSave={props.onSwitch} />
      {props.on && (
        <>
          {failed ? (
            <ProblemNote problem={problemOf(failed.error!, failed.missing, !navigator.onLine)} onRetry={failed.retry} />
          ) : (
            <>
              <div class={again ? "forecast-again" : undefined}>
                <TimeChart label="The Net Worth, worked out both ways" mode="lines" series={ways.flatMap(seriesOf)} today={props.today} from={from} bandLabel={props.bandLabel} currency={currency} close />
              </div>
              <p class="forecast-status" role="status" data-running={finished < of ? "" : undefined}>
                {finished < of && <progress max={of} value={finished} aria-label="Working out the runs" />}
                <span>{finished < of ? `${again ? "Working them out again" : "Working them out"}: ${finished} of ${of} runs` : `${of} runs of ${num(props.samples)} samples on this device`}</span>
              </p>
              <div class="forecast-compare-table">
                <table class="figures">
                  <thead>
                    <tr>
                      <th scope="col">{end === undefined ? "On the last day" : `On ${shortDate(dateOf(end))}`}</th>
                      {ways.map((c) => (
                        <th key={c.way.mode} scope="col">
                          {c.way.short}
                          <small>{c.way.who}</small>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <Line name="The first run’s mean" ways={ways} of={(c) => c.first && amount(c.first.value, currency)} />
                    <Line name="Its band" ways={ways} of={(c) => (c.first?.lo !== undefined && c.first.hi !== undefined ? amountRange(c.first.lo, c.first.hi, currency) : undefined)} />
                    <Line name={`The means of ${RUNS} runs`} ways={ways} of={(c) => c.spread && c.finished === RUNS && amountRange(c.spread.lowest, c.spread.highest, currency)} />
                    <Line name="They differ by" ways={ways} of={(c) => c.spread && c.finished === RUNS && (c.spread.share === undefined ? amount(c.spread.deviation, currency) : `± ${percent(c.spread.share, 2)}`)} />
                    <Line name="A run takes" ways={ways} of={(c) => c.runMs !== undefined && took(c.runMs)} />
                  </tbody>
                </table>
              </div>
              <p class="hint">
                {same
                  ? "Every run gives the same here: nothing that this forecast depends on is uncertain, and then the two ways agree."
                  : "The thick line and the band are the first run of each way, and the thin lines its other runs. Look at how far the thin lines of one way are from each other: that is how much the same data gives another answer the next time. “They differ by” says it as a number, the standard deviation of the runs’ means on the last day. Then look at whether the two bands differ, which they do where accounts depend on each other."}
              </p>
              <p class="hint">Redrawn runs here use pefi’s random numbers, not pefigo’s own. They move from run to run as pefigo’s forecasts do, and no single one is a run that pefigo would show.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}

function Line({ name, ways, of }: { name: string; ways: readonly Compared[]; of: (c: Compared) => string | false | undefined }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      {ways.map((c) => (
        <td key={c.way.mode}>{of(c) || <span class="none">…</span>}</td>
      ))}
    </tr>
  );
}
