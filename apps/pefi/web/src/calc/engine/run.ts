/**
 * Runs a forecast in steps. In "paths" mode the futures are worked in chunks,
 * each from the first day to the last: after the first chunk there is a whole
 * forecast, which every further chunk makes steadier. In "redraw" mode all
 * samples go through each day together, as in pefigo, and the forecast grows
 * from the first day on.
 *
 * Nothing runs between steps and nothing is held outside the run, so a run
 * that isn't needed any more is just dropped.
 */
import { type Config, redraw } from "../uncertain.ts";
import { Chunk, type Speed } from "./chunk.ts";
import { paths } from "./paths.ts";
import { type Plan, plan as makePlan } from "./plan.ts";
import { type Random, Sfc32 } from "./random.ts";
import { Stats } from "./stats.ts";
import type { ForecastInput, ForecastOptions, ForecastResult } from "./types.ts";

/** How many futures a chunk has. It is part of what a seed means: another size gives other random numbers. */
export const CHUNK = 256;

export interface RunSettings {
  /** Another chunk size than CHUNK, for tests. */
  readonly chunk?: number;
  /** Another generator than sfc32, by chunk: Go's own, to replay a forecast of pefigo's. */
  readonly random?: (chunk: number) => Random;
  /** In redraw mode: keep every sample and use the random numbers exactly as pefigo does. */
  readonly literal?: boolean;
  /** In paths mode: how growth is worked out. Without it, by leaps. */
  readonly speed?: Speed;
}

export class ForecastRun {
  private readonly plan: Plan;
  private readonly options: ForecastOptions;
  private readonly settings: RunSettings;
  private readonly stats: Stats;
  private readonly sizes: number[];
  private index = 0;
  private chunk: Chunk | undefined;
  private finished = 0;

  constructor(input: ForecastInput, options: ForecastOptions, settings: RunSettings = {}) {
    if (!Number.isInteger(options.samples) || options.samples < 1) throw new Error("a forecast needs at least one sample");
    this.plan = makePlan(input, options.series);
    this.options = options;
    this.settings = settings;
    const size = options.mode === "paths" ? (settings.chunk ?? CHUNK) : options.samples;
    this.sizes = [];
    for (let left = options.samples; left > 0; left -= size) this.sizes.push(Math.min(size, left));
    this.stats = new Stats(this.plan, options.quantiles ?? [], this.sizes.length === 1);
  }

  get done(): boolean {
    return this.index >= this.sizes.length;
  }

  /**
   * Does some of the work: about `work` days of one future. It answers true
   * when a chunk was finished by it, which is when the result has changed as
   * a whole.
   */
  step(work = 200_000): boolean {
    if (this.done) return false;
    const size = this.sizes[this.index]!;
    this.chunk ??= new Chunk(
      this.plan,
      this.config(size),
      this.options.mode,
      {
        report: (reportIndex, balances, config) => this.stats.report(reportIndex, balances, config),
        transfer: this.index === 0 ? this.options.onTransfer : undefined,
      },
      this.settings.speed,
    );
    this.chunk.advance(Math.max(1, Math.floor(work / size)));
    if (!this.chunk.done) return false;
    this.chunk = undefined;
    this.finished += size;
    this.index++;
    return true;
  }

  private config(size: number): Config {
    const random = this.settings.random?.(this.index) ?? new Sfc32(this.options.seed, this.index);
    return this.options.mode === "paths" ? paths(random, size) : redraw(random, size, this.settings.literal);
  }

  /**
   * The forecast so far. Between two chunks every day has the same futures in
   * it. In the middle of a chunk the first days have that chunk's too.
   */
  result(): ForecastResult {
    return {
      days: this.plan.reportDays,
      series: this.stats.results(),
      samples: this.options.mode === "paths" ? this.finished : this.options.samples,
      reported: this.plan.length === 0 ? 0 : this.stats.reported,
      done: this.done,
    };
  }
}

/** Runs a forecast to its end. */
export function runForecast(input: ForecastInput, options: ForecastOptions, settings?: RunSettings): ForecastResult {
  const run = new ForecastRun(input, options, settings);
  while (!run.done) run.step(Infinity);
  return run.result();
}
