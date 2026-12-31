// What one screen sees of the forecast it asks for, as the data and the
// parameters under it change: the latest result stays while the next is
// worked out, and the next is only started a moment after the last change.
import type { ForecastSetup } from "../calc/plans/index.ts";
import type { TaxQuestion } from "../tax/answers.ts";
import type { Job, Points } from "./job.ts";
import type { Run, Runs } from "./runs.ts";

/** How long after the last change the next forecast is started, in milliseconds. */
export const SETTLE_MS = 600;

/** A forecast as a screen shows it. */
export interface Forecast {
  /** What the chart shows before any point: the series with their history, and the date lines. */
  readonly setup?: ForecastSetup;
  /** The latest result. While `again` is set, it is of what was asked for before. */
  readonly points?: Points;
  /** Whether a forecast is being worked out, or about to be. */
  readonly running: boolean;
  /** How far the run is, from 0 to 1. */
  readonly progress: number;
  /** Whether what is shown is of earlier data or parameters, and being worked out again. */
  readonly again: boolean;
  /** How long the finished forecast took to work out on this device, in milliseconds. */
  readonly tookMs?: number;
  /** When it was finished, in milliseconds since 1970. */
  readonly at?: number;
  /** Whether it was kept on the device from an earlier time. */
  readonly kept: boolean;
  /** Why there is no forecast, in pefigo's words. */
  readonly error?: string;
  /** What was asked of Skatteverket's data and isn't on the device. The forecast may change when it has come. */
  readonly missing: readonly TaxQuestion[];
  /** Works a failed forecast out once more. */
  retry(): void;
}

/** What is asked for: the key of the forecast, and how to make its job if it has to be worked out. */
export interface Wanted {
  readonly key: string;
  readonly job: () => Job;
}

/** How to do something later, and how to call that off. */
export type After = (ms: number, work: () => void) => () => void;

const NOTHING: readonly TaxQuestion[] = [];

function progressOf(run: Run | undefined): number {
  if (!run || run.status === "waiting") return 0;
  if (run.status === "done") return 1;
  const points = run.points;
  if (!points) return 0;
  // Following futures, a result has all the days and some of the futures. Redrawing, all the samples and some of the days.
  const days = points.days.length === 0 ? 1 : points.reported / points.days.length;
  return Math.min(1, (points.samples / Math.max(1, points.of)) * days);
}

export class Follow {
  private readonly runs: Runs;
  private readonly after: After;
  private readonly tell: () => void;
  private wanted: Wanted | undefined;
  /** The run that is watched, and how to stop. */
  private watched: { key: string; run: Run; stop: () => void } | undefined;
  /** What is on screen, which may be of an earlier key. */
  private shown: { key: string; setup?: ForecastSetup; points?: Points; run: Run } | undefined;
  private cancelTimer: (() => void) | undefined;
  private closed = false;
  /** What the screen shows. It is another object whenever something changed. */
  view: Forecast;

  constructor(runs: Runs, after: After, tell: () => void) {
    this.runs = runs;
    this.after = after;
    this.tell = tell;
    this.view = this.viewNow();
  }

  /**
   * Says what the screen wants now. The first forecast, and one that is
   * remembered, is there at once. Any other is started a moment after the
   * last call, and what ran until then is ended at once: a forecast of data
   * that has changed is of no use.
   */
  want(wanted: Wanted | undefined): void {
    if (this.closed || wanted?.key === this.wanted?.key) return;
    const first = this.wanted === undefined && this.shown === undefined;
    this.wanted = wanted;
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    this.unwatch();
    if (!wanted) {
      this.shown = undefined;
    } else if (first || this.runs.remembered(wanted.key)) {
      this.watch(wanted);
    } else {
      this.cancelTimer = this.after(SETTLE_MS, () => {
        this.cancelTimer = undefined;
        this.watch(wanted);
        this.changed();
      });
    }
    this.changed();
  }

  /** The screen is gone: what only it waited for is ended. */
  close(): void {
    this.closed = true;
    this.cancelTimer?.();
    this.unwatch();
  }

  private watch(wanted: Wanted): void {
    const watched = { key: wanted.key, run: undefined as unknown as Run, stop: () => {} };
    this.watched = watched;
    watched.stop = this.runs.watch(wanted.key, wanted.job, (run) => {
      if (this.watched !== watched) return;
      const told = watched.run !== undefined;
      watched.run = run;
      this.take(wanted.key, run);
      // The first word comes while watching starts, and whoever started it says so.
      if (told) this.changed();
    });
  }

  private unwatch(): void {
    const watched = this.watched;
    this.watched = undefined;
    watched?.stop();
  }

  /** Puts a run's result on screen once it has one. Until then, what was there stays. */
  private take(key: string, run: Run): void {
    if (run.status === "failed") this.shown = undefined;
    else if (run.points) this.shown = { key, setup: run.setup, points: run.points, run };
    else if (run.setup && (this.shown === undefined || this.shown.key === key)) this.shown = { key, setup: run.setup, run };
  }

  private changed(): void {
    this.view = this.viewNow();
    this.tell();
  }

  private viewNow(): Forecast {
    const { wanted, watched, shown } = this;
    const run = watched?.run;
    const current = shown !== undefined && shown.key === wanted?.key;
    const settled = run?.status === "done" || run?.status === "failed";
    return {
      ...(shown?.setup && { setup: shown.setup }),
      ...(shown?.points && { points: shown.points }),
      running: wanted !== undefined && !settled,
      progress: progressOf(run),
      again: shown !== undefined && !current,
      ...(current && run?.status === "done" && { tookMs: run.tookMs, at: run.at }),
      kept: current && run?.kept === true,
      ...(run?.status === "failed" && { error: run.error ?? "The forecast failed." }),
      missing: run?.missing ?? NOTHING,
      retry: () => wanted && this.runs.again(wanted.key),
    };
  }
}
