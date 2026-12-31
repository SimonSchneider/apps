// What the Web Worker does with a forecast: build the run, step it, and send
// what there is as it goes. Nothing here knows that it is in a worker, so a
// test runs it as it is.
import type { ForecastResult } from "../calc/engine/types.ts";
import { type Prepared, bounds, givenOf, household, prepareForecast, runOf } from "../calc/plans/index.ts";
import { type Job, type Points, SUM, type Update } from "./job.ts";

/** At most this often a result is sent that isn't the first or the last. */
export const EVERY_MS = 250;

/** The forecast with the sum of every account as one more line, and its bounds as the quantiles. */
function withSum(prepared: Prepared, share: number): Prepared {
  const accountIds = prepared.series.flatMap((s) => s.accountIds);
  return { ...prepared, series: [...prepared.series, { id: SUM, accountIds }], quantiles: bounds(share) };
}

function pointsOf(result: ForecastResult, of: number, summed: boolean): Points {
  const lines = result.series.map((s) => ({ id: s.id, mean: s.mean, quantiles: s.quantiles }));
  const sum = summed ? lines.pop() : undefined;
  // Bounds were worked out for every line, as the sum needs them. Only the sum's were asked for.
  const series = summed ? lines.map((line) => ({ ...line, quantiles: [] })) : lines;
  return { days: result.days, series, ...(sum && { sum }), reported: result.reported, samples: result.samples, of, done: result.done };
}

/**
 * Works a forecast out and sends it as it grows: the setup, a first result as
 * soon as there is one, then one now and then, and the whole at the end.
 * Following each future, a result is a whole forecast of the futures so far.
 * Redrawing, as pefigo does, it is the first days of all of them. It throws
 * where pefigo's forecast fails.
 */
export function forecastWork(job: Job, send: (update: Update) => void, now: () => number = () => performance.now()): void {
  const given = givenOf(job.given);
  let prepared: Prepared;
  try {
    prepared = prepareForecast(household(job.book, given), job.params);
  } catch (err) {
    // A gross Salary without its Tax Table fails the forecast: the page fetches what was missing, and asks again.
    if (given.tax.missing.length > 0) send({ missing: given.tax.missing });
    throw err;
  }
  const summed = job.band !== undefined;
  if (summed) prepared = withSum(prepared, job.band!);
  const run = runOf(prepared);
  send({ setup: prepared.setup, missing: given.tax.missing });
  const following = prepared.mode === "paths";
  let sent: number | undefined;
  while (!run.done) {
    const whole = run.step();
    if (run.done) break;
    // Between two chunks of futures the result is a whole forecast. In the middle of one it isn't, unless the days come one by one.
    if (following && !whole) continue;
    const time = now();
    if (sent !== undefined && time - sent < EVERY_MS) continue;
    if (!following && run.result().reported === 0) continue;
    sent = time;
    send({ points: pointsOf(run.result(), prepared.samples, summed) });
  }
  send({ points: pointsOf(run.result(), prepared.samples, summed) });
  // A table that only the run itself asked for.
  if (given.tax.missing.length > 0) send({ missing: given.tax.missing });
}
