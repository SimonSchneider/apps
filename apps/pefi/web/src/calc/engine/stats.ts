/**
 * What a forecast reports: for every series and reported day the mean, and
 * the quantiles asked for. A series is the sum of its accounts, added up in
 * order (pefigo's forecastFold).
 *
 * Futures come in chunks, and every future of every day is not kept: 10,000
 * futures of 30 accounts on 360 days would be 860 MB. A point keeps a sum and
 * a count, 25 bytes with its state. Where quantiles are asked for and the
 * futures differ, it also keeps a sketch of about 5 KB (sketch.ts): 54 MB for
 * those 10,800 points, however many futures there are. With one chunk nothing
 * is sketched: the answers are pefigo's own mean and quantiles.
 */
import { type Config, type Value, add, fixed, mean, quantiles } from "../uncertain.ts";
import type { Sink } from "./chunk.ts";
import type { Plan } from "./plan.ts";
import { type Sketch, insert, insertAll, newSketch, quantilesOf } from "./sketch.ts";
import type { SeriesResult } from "./types.ts";

const EMPTY = 0;
/** A fixed value, the same in every chunk so far. */
const FIXED = 1;
/** Samples that are all one number, in every chunk so far. */
const REPEATED = 2;
const SPREAD = 3;

export class Stats implements Sink {
  private readonly plan: Plan;
  private readonly shares: readonly number[];
  /** Whether all futures come in one chunk. Then nothing has to be merged, and every point is pefigo's own. */
  private readonly whole: boolean;
  private readonly days: number;
  // By point: the series' place times the number of days, plus the day's place.
  private readonly state: Uint8Array;
  private readonly same: Float64Array;
  private readonly sum: Float64Array;
  private readonly count: Float64Array;
  private readonly sketches: (Sketch | undefined)[];
  private sorted = new Float64Array(0);
  // For one chunk: the answers themselves.
  private readonly means: Float64Array;
  private readonly bounds: Float64Array;
  /** How many of the reported days have numbers. */
  reported = 0;

  constructor(plan: Plan, shares: readonly number[], whole: boolean) {
    this.plan = plan;
    this.shares = shares;
    this.whole = whole;
    this.days = plan.reportDays.length;
    const points = plan.series.length * this.days;
    this.state = new Uint8Array(whole ? 0 : points);
    this.same = new Float64Array(whole ? 0 : points);
    this.sum = new Float64Array(whole ? 0 : points);
    this.count = new Float64Array(whole ? 0 : points);
    this.sketches = whole || shares.length === 0 ? [] : new Array<Sketch | undefined>(points).fill(undefined);
    this.means = new Float64Array(whole ? points : 0);
    this.bounds = new Float64Array(whole ? points * shares.length : 0);
  }

  report(reportIndex: number, balances: readonly Value[], config: Config): void {
    this.plan.series.forEach((series, s) => {
      // The first value is kept as it is: adding it to a fixed 0 would draw new samples from it.
      let total: Value = series.accounts.length === 0 ? fixed(0) : balances[series.accounts[0]!]!;
      for (let i = 1; i < series.accounts.length; i++) total = add(config, total, balances[series.accounts[i]!]!);
      const point = s * this.days + reportIndex;
      if (this.whole) this.answer(point, total);
      else this.fold(point, total, config.samples);
    });
    this.reported = Math.max(this.reported, reportIndex + 1);
  }

  /** pefigo's point: the value's own mean and quantiles. */
  private answer(point: number, total: Value): void {
    this.means[point] = mean(total);
    if (this.shares.length === 0) return;
    const q = quantiles(total);
    this.shares.forEach((p, i) => (this.bounds[point * this.shares.length + i] = q(p)));
  }

  /** Adds a chunk's samples to a point, in order, so that the sum is the one of all samples added up one by one. */
  private fold(point: number, total: Value, size: number): void {
    if (total.kind !== "fixed" && total.kind !== "repeated" && total.kind !== "empirical") throw new Error(`a balance can't be ${total.kind} when futures are followed`);
    if (total.kind === "fixed") {
      if (this.state[point] === EMPTY || (this.state[point] === FIXED && this.same[point] === total.value)) {
        this.state[point] = FIXED;
        this.same[point] = total.value;
        this.count[point]! += size;
        return;
      }
      // Fixed in this chunk only: then it counts as that many equal samples.
      total = { kind: "repeated", value: total.value, count: size };
    } else if (this.state[point] === FIXED) {
      this.state[point] = REPEATED;
      this.sum[point] = addUp(0, this.same[point]!, this.count[point]!);
    }

    if (total.kind === "repeated") {
      this.sum[point] = addUp(this.sum[point]!, total.value, total.count);
      if (this.state[point] === EMPTY || (this.state[point] === REPEATED && this.same[point] === total.value)) {
        this.state[point] = REPEATED;
        this.same[point] = total.value;
      } else {
        this.spread(point, Float64Array.of(total.value));
        const sketch = this.sketches[point];
        if (sketch !== undefined) insert(sketch, total.value, total.count);
      }
      this.count[point]! += total.count;
      return;
    }

    const samples = total.samples;
    let sum = this.sum[point]!;
    for (let i = 0; i < samples.length; i++) sum += samples[i]!;
    this.sum[point] = sum;
    if (this.state[point] !== SPREAD) this.spread(point, this.shares.length === 0 ? samples : this.inOrder(samples));
    const sketch = this.sketches[point];
    if (sketch !== undefined) insertAll(sketch, samples);
    this.count[point]! += samples.length;
  }

  /** A chunk's samples sorted, in a place that the next call uses again. */
  private inOrder(samples: ArrayLike<number>): Float64Array {
    if (this.sorted.length !== samples.length) this.sorted = new Float64Array(samples.length);
    this.sorted.set(samples);
    return this.sorted.sort();
  }

  /** Makes the point one of differing samples, with a sketch from these first ones, which are sorted, if quantiles are asked for. */
  private spread(point: number, first: ArrayLike<number>): void {
    if (this.state[point] === SPREAD) return;
    const before = this.state[point] === REPEATED ? this.count[point]! : 0;
    this.state[point] = SPREAD;
    if (this.shares.length === 0) return;
    const sketch = newSketch(first, before > 0 ? this.same[point]! : undefined);
    this.sketches[point] = sketch;
    // The equal samples of the chunks before.
    if (before > 0) insert(sketch, this.same[point]!, before);
  }

  /** The result so far. */
  results(): SeriesResult[] {
    const shares = this.shares;
    return this.plan.series.map((series, s) => {
      const from = s * this.days;
      if (this.whole) {
        return {
          id: series.id,
          mean: this.means.slice(from, from + this.days).fill(NaN, this.reported),
          quantiles: shares.map((_, i) => Float64Array.from({ length: this.days }, (_, d) => (d < this.reported ? this.bounds[(from + d) * shares.length + i]! : NaN))),
        };
      }
      const means = new Float64Array(this.days).fill(NaN);
      const bounds = shares.map(() => new Float64Array(this.days).fill(NaN));
      for (let d = 0; d < this.days; d++) {
        const point = from + d;
        const state = this.state[point]!;
        if (state === EMPTY) continue;
        const count = this.count[point]!;
        if (state === FIXED) {
          means[d] = this.same[point]!;
          shares.forEach((_, i) => (bounds[i]![d] = this.same[point]!));
          continue;
        }
        means[d] = this.sum[point]! / count;
        if (shares.length === 0) continue;
        // Equal samples go through pefigo's interpolation, which can change their last digit.
        const q = state === REPEATED ? quantiles({ kind: "repeated", value: this.same[point]!, count }) : quantilesOf(this.sketches[point]!, count);
        shares.forEach((p, i) => (bounds[i]![d] = q(p)));
      }
      return { id: series.id, mean: means, quantiles: bounds };
    });
  }
}

/** sum with value added to it count times, one by one: not the same number as adding their product. */
function addUp(sum: number, value: number, count: number): number {
  for (let i = 0; i < count; i++) sum += value;
  return sum;
}
