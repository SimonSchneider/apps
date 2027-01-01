// What the page and the Web Worker say to each other about a forecast. All of
// it is plain data, so that it can be posted, and kept on the device.
import type { Day } from "../calc/day.ts";
import type { ForecastParams, ForecastSetup, PlainGiven } from "../calc/plans/index.ts";
import type { Book } from "../model/book.ts";
import type { TaxQuestion } from "../tax/answers.ts";

/** What a screen asks for. */
export interface Asked {
  /** The forecast's parameters. Without a seed it is 0, so the same data gives the same forecast on every device. */
  readonly params: ForecastParams;
  /**
   * Also the sum of every account, with the bounds of this share of outcomes:
   * 0.8 for the band around the middle 80 %. The Overview's chart stacks the
   * Account Types, and the band of a sum can't be had from the bands of its
   * parts. It comes from the same futures, in the same run.
   */
  readonly band?: number;
}

/** A forecast to work out: what `plainOf(h)` gives, and what is asked for. */
export interface Job extends Asked {
  readonly book: Book;
  readonly given: PlainGiven;
}

/** One line of a forecast: an account, an Account Type, or the total. */
export interface Line {
  readonly id: string;
  /** The mean on each of the days. */
  readonly mean: Float64Array;
  /** For each of the quantiles asked for, its value on each of the days. */
  readonly quantiles: readonly Float64Array[];
}

/** A forecast as far as it is worked out. */
export interface Points {
  /** The reported days, in order. */
  readonly days: readonly Day[];
  /** In the order of the setup's series. */
  readonly series: readonly Line[];
  /** The sum of every account with its lower and upper bound, if a band was asked for. */
  readonly sum?: Line;
  /** How many of the days have their numbers. When pefigo's way of sampling runs, they come one by one. */
  readonly reported: number;
  /** How many futures are in it, and how many there will be. */
  readonly samples: number;
  readonly of: number;
  readonly done: boolean;
}

/** What the worker sends while it works. A failure is the error of `startWork`, with pefigo's text. */
export type Update =
  /** What the chart shows before any point, and what was asked of Skatteverket's data and isn't on the device. */
  | { readonly setup: ForecastSetup; readonly missing: readonly TaxQuestion[] }
  | { readonly points: Points }
  /** Sent before a failure, which may be for the lack of them. */
  | { readonly missing: readonly TaxQuestion[] };

/** The ID of the sum's line. No account and no Account Type has it. */
export const SUM = "sum of all";
