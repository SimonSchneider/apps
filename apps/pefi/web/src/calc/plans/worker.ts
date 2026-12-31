/**
 * A forecast from plain data, for a Web Worker: everything it takes can be
 * posted, and what it returns is stepped there.
 */
import type { Book } from "../../model/book.ts";
import type { TaxQuestion } from "../../tax/answers.ts";
import { ForecastRun, type RunSettings } from "../engine/run.ts";
import { type ForecastParams, type ForecastSetup, type Prepared, prepareForecast } from "./chart.ts";
import { type PlainGiven, givenOf } from "./given.ts";
import { household } from "./household.ts";

export interface ForecastJob {
  readonly book: Book;
  readonly given: PlainGiven;
  readonly params?: ForecastParams;
}

export interface StartedForecast {
  /** What the chart shows before any point is worked out. It is plain data. */
  readonly setup: ForecastSetup;
  /** Step it until it is done, and read its result between the steps. Without a forecast to run, it is done after one step and has no days. */
  readonly run: ForecastRun;
  /** What was asked of Skatteverket's data and isn't on the device. While there is any, a gross Salary may be taxed by another year's table. */
  readonly missing: readonly TaxQuestion[];
}

/** The run of a prepared forecast. */
export function runOf(prepared: Prepared, settings?: RunSettings): ForecastRun {
  // Nothing to run takes no more than one sample to say so.
  const samples = prepared.input.end > prepared.input.start ? prepared.samples : 1;
  return new ForecastRun(prepared.input, { mode: prepared.mode, samples, seed: prepared.seed, series: prepared.series, quantiles: prepared.quantiles }, settings);
}

/**
 * Starts a forecast. It throws where pefigo fails before a forecast runs:
 * parameters that aren't valid, or a forecast that can't be loaded.
 */
export function startForecast(job: ForecastJob): StartedForecast {
  const given = givenOf(job.given);
  const prepared = prepareForecast(household(job.book, given), job.params);
  return { setup: prepared.setup, run: runOf(prepared), missing: given.tax.missing };
}
