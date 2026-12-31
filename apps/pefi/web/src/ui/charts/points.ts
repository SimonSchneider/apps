// Points over time: reading a value between two of them, and leaving out those that a chart of some width can't show.
import { type Day, parts } from "../../calc/day.ts";

/** A value on a day. A forecast's point can have the bounds of its band. */
export interface Point {
  day: Day;
  value: number;
  lo?: number;
  hi?: number;
}

/** The place of the last point on or before a day, or -1. Points are in the order of their days. */
export function indexAt(points: readonly Point[], day: number): number {
  let [lo, hi] = [0, points.length - 1];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.day <= day) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi;
}

const between = (a: number | undefined, b: number | undefined, t: number): number | undefined => (a === undefined || b === undefined ? undefined : a + (b - a) * t);

/** A series on a day, along the straight line between its points as the chart draws it. Nothing before its first and after its last point. */
export function pointAt(points: readonly Point[], day: number): Point | undefined {
  const i = indexAt(points, day);
  const a = points[i];
  if (!a) return undefined;
  if (a.day === day) return a;
  const b = points[i + 1];
  if (!b) return undefined;
  const t = (day - a.day) / (b.day - a.day);
  // A band opens at the last point without one, where both bounds are the value.
  const [lo, hi] = [between(a.lo ?? (b.lo === undefined ? undefined : a.value), b.lo, t), between(a.hi ?? (b.hi === undefined ? undefined : a.value), b.hi, t)];
  return { day, value: a.value + (b.value - a.value) * t, ...(lo !== undefined && hi !== undefined && { lo, hi }) };
}

/** The history and the forecast of a series as one line. `split` is the place of the last point of the history, where the forecast takes over. It is -1 without a history, and the last place without a forecast. */
export interface Joined {
  points: Point[];
  split: number;
}

/** History before the forecast's first day, then the forecast. */
export function join(history: readonly Point[], forecast: readonly Point[] = []): Joined {
  const first = forecast[0];
  const past = first ? history.slice(0, indexAt(history, first.day - 1) + 1) : history.slice();
  return { points: past.concat(forecast), split: past.length - 1 };
}

/**
 * The points from one day to another that a chart with so many columns of
 * pixels needs: per column the first, the lowest, the highest and the last, so
 * that a peak between them is still drawn. One point outside either end stays,
 * so the line runs to the edge.
 */
export function thin(points: readonly Point[], from: Day, to: Day, columns: number): Point[] {
  const start = Math.max(0, indexAt(points, from));
  const end = Math.min(points.length - 1, indexAt(points, to - 1e-9) + 1);
  if (end < start) return [];
  if (end - start + 1 <= columns * 4 || columns < 1 || to <= from) return points.slice(start, end + 1);
  const out: Point[] = [];
  const perDay = columns / (to - from);
  let i = start;
  while (i <= end) {
    const column = Math.floor((points[i]!.day - from) * perDay);
    let [first, low, high, last] = [i, i, i, i];
    for (; i <= end && Math.floor((points[i]!.day - from) * perDay) === column; i++) {
      if (points[i]!.value < points[low]!.value) low = i;
      if (points[i]!.value > points[high]!.value) high = i;
      last = i;
    }
    for (const k of [first, Math.min(low, high), Math.max(low, high), last]) {
      if (out.at(-1) !== points[k]) out.push(points[k]!);
    }
  }
  return out;
}

/** Every day that any of the series has a point on, from one day to another, in order and once each. */
export function unionDays(series: readonly (readonly Point[])[], from: Day, to: Day): number[] {
  let count = 0;
  for (const points of series) count += points.length;
  const all = new Float64Array(count);
  let n = 0;
  for (const points of series) {
    for (let i = Math.max(0, indexAt(points, from - 1e-9) + 1); i < points.length && points[i]!.day <= to; i++) all[n++] = points[i]!.day;
  }
  const sorted = all.subarray(0, n).sort();
  const days: number[] = [];
  for (let i = 0; i < n; i++) if (i === 0 || sorted[i] !== sorted[i - 1]) days.push(sorted[i]!);
  return days;
}

/** The place of the day nearest to one, in days that are in order. -1 if there are none. */
export function nearest(days: readonly number[], day: number): number {
  let [lo, hi] = [0, days.length - 1];
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (days[mid]! < day) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && day - days[lo - 1]! <= days[lo]! - day ? lo - 1 : lo;
}

/**
 * At most `max` of some days, as pefigo's Balance History picks its bars: the
 * last day of each period of 1, 2, 3, 4 or 6 months, and then of whole years,
 * with the shortest period that is few enough. The table of a chart uses it.
 */
export function lastPerPeriod(days: readonly Day[], max: number): Day[] {
  if (days.length <= max || max <= 1) return days.slice();
  for (let months = 1; ; months = months < 4 ? months + 1 : months === 4 ? 6 : months === 6 ? 12 : months + 12) {
    const out: Day[] = [];
    let previous = -1;
    for (const day of days) {
      const p = parts(Math.floor(day));
      const period = Math.floor((p.year * 12 + p.month - 1) / months);
      if (period === previous) out[out.length - 1] = day;
      else out.push(day);
      previous = period;
    }
    if (out.length <= max) return out;
  }
}
