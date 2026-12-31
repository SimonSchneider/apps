// The two ways of sampling, next to each other: the same forecast worked out
// several times each way, with other random numbers every time, and how much
// its result moves from one run to the next. Nothing here draws, so it can
// be tested.
import { type ForecastParams, TOTAL } from "../../../calc/plans/index.ts";
import type { Forecast } from "../../../forecast/follow.ts";
import type { Asked } from "../../../forecast/job.ts";
import { endOf } from "./series.ts";

/** How often each way is run. The first run is the one whose band is drawn. */
export const RUNS = 8;

export const WAYS = [
  { mode: "paths", name: "Each future followed", short: "Followed", who: "pefi" },
  { mode: "redraw", name: "Redrawn every day", short: "Redrawn", who: "pefigo’s way" },
] as const;

export type Way = (typeof WAYS)[number];

/**
 * What is asked for: every way with every seed, in total. The first of the
 * followed ones is the page's own forecast in total, so they share one run.
 */
export function comparisonAsked(params: ForecastParams, runs = RUNS): Asked[] {
  return WAYS.flatMap((way) =>
    Array.from({ length: runs }, (_, seed) => ({ params: { ...params, groupBy: "total" as const, ...(way.mode !== "paths" && { mode: way.mode }), ...(seed !== 0 && { seed }) } })),
  );
}

/** How much a number moves between runs. */
export interface Spread {
  /** How many runs it is of. */
  runs: number;
  lowest: number;
  highest: number;
  /** The mean of the runs' results. */
  mean: number;
  /** Their standard deviation, as the plan's finding has it: of the runs themselves, not an estimate for more of them. */
  deviation: number;
  /** The deviation as a share of the mean. Nothing where the mean is 0. */
  share: number | undefined;
}

export function spreadOf(values: readonly number[]): Spread | undefined {
  if (values.length === 0) return undefined;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const deviation = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
  return { runs: values.length, lowest: Math.min(...values), highest: Math.max(...values), mean, deviation, share: mean === 0 ? undefined : deviation / Math.abs(mean) };
}

/** One way, as far as its runs are worked out. */
export interface Compared {
  way: Way;
  /** The runs, the first one first. */
  runs: readonly Forecast[];
  finished: number;
  /** The first run's Net Worth on the last day, with its bounds. */
  first: ReturnType<typeof endOf>;
  /** Of the mean on the last day, over the runs that are finished. */
  spread: Spread | undefined;
  /** How long a run took on this device, on average, in milliseconds. */
  runMs: number | undefined;
}

const finishedOf = (run: Forecast): boolean => !run.running && run.error === undefined && run.points?.done === true && !run.again;

/** The forecasts of `comparisonAsked`, by way. */
export function compared(forecasts: readonly Forecast[], runs = RUNS): Compared[] {
  return WAYS.map((way, w) => {
    const own = forecasts.slice(w * runs, (w + 1) * runs);
    const done = own.filter(finishedOf);
    const finals = done.flatMap((run) => {
      const end = endOf(run, TOTAL);
      return end ? [end.value] : [];
    });
    const times = done.flatMap((run) => (run.tookMs === undefined ? [] : [run.tookMs]));
    return {
      way,
      runs: own,
      finished: done.length,
      first: own[0] && finishedOf(own[0]) ? endOf(own[0], TOTAL) : undefined,
      spread: spreadOf(finals),
      runMs: times.length ? times.reduce((sum, ms) => sum + ms, 0) / times.length : undefined,
    };
  });
}
