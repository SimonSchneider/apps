// Stacking series on shared days: what is positive stacks upwards from zero and what is negative downwards, as pefigo's Balance History does.
import { type Point, indexAt } from "./points.ts";

/**
 * The days that a stack is drawn on: of the days given, the last one in each
 * of `count` equal parts of the time from one day to another, and always the
 * first and the last. Days in `keep` stay too, such as where the forecast starts.
 */
export function columns(days: readonly number[], from: number, to: number, count: number, keep: readonly number[] = []): number[] {
  if (days.length <= count || count < 2 || to <= from) return days.slice();
  const kept = new Set(keep);
  const out: number[] = [];
  let previous = -1;
  days.forEach((day) => {
    const part = Math.min(count - 1, Math.floor(((day - from) / (to - from)) * count));
    // The last of a part replaces the one before it, unless that one must stay.
    if (part === previous && out.length > 1 && !kept.has(out.at(-1)!)) out[out.length - 1] = day;
    else out.push(day);
    previous = part;
  });
  return out;
}

/** A series on each of some days, along the line between its points. It counts as nothing before its first and after its last point. */
export function sample(points: readonly Point[], days: readonly number[]): Float64Array {
  const out = new Float64Array(days.length);
  let i = Math.max(0, indexAt(points, days[0] ?? 0));
  days.forEach((day, k) => {
    while (i + 1 < points.length && points[i + 1]!.day <= day) i++;
    const [a, b] = [points[i], points[i + 1]];
    if (!a || a.day > day) return;
    if (a.day === day) out[k] = a.value;
    else if (b) out[k] = a.value + ((b.value - a.value) * (day - a.day)) / (b.day - a.day);
  });
  return out;
}

/**
 * The same series with a day added wherever one of them goes through zero
 * between two days. Without it, a series that turns negative would cut through
 * the others on its way from above zero to below.
 */
export function withCrossings(days: readonly number[], rows: readonly Float64Array[]): { days: number[]; rows: Float64Array[] } {
  const added: { after: number; t: number; row: number }[] = [];
  rows.forEach((row, r) => {
    for (let i = 0; i + 1 < row.length; i++) {
      const [a, b] = [row[i]!, row[i + 1]!];
      if (a * b < 0) added.push({ after: i, t: a / (a - b), row: r });
    }
  });
  if (!added.length) return { days: days.slice(), rows: rows.slice() };
  added.sort((p, q) => p.after - q.after || p.t - q.t);
  const length = days.length + added.length;
  const outDays: number[] = [];
  const out = rows.map(() => new Float64Array(length));
  let [next, n] = [0, 0];
  for (let i = 0; i < days.length; i++) {
    outDays.push(days[i]!);
    rows.forEach((row, r) => (out[r]![n] = row[i]!));
    n++;
    for (; next < added.length && added[next]!.after === i; next++, n++) {
      const { t, row: zero } = added[next]!;
      outDays.push(days[i]! + (days[i + 1]! - days[i]!) * t);
      rows.forEach((row, r) => (out[r]![n] = r === zero ? 0 : row[i]! + (row[i + 1]! - row[i]!) * t));
    }
  }
  return { days: outDays, rows: out };
}

/** Where a stack is before a series is put on it: the sum of the positive values before it, and that of the negative ones. */
export interface Base {
  up: Float64Array;
  down: Float64Array;
}

export interface Stack {
  /** For each series, in their order. The first is nearest to zero. */
  bases: Base[];
  /** The top of the stack: the sum of what is positive. */
  top: Float64Array;
  /** The bottom of the stack: the sum of what is negative. */
  bottom: Float64Array;
}

export function stack(rows: readonly Float64Array[]): Stack {
  const length = rows[0]?.length ?? 0;
  const [top, bottom] = [new Float64Array(length), new Float64Array(length)];
  const bases = rows.map((row) => {
    const base = { up: top.slice(), down: bottom.slice() };
    for (let i = 0; i < length; i++) {
      if (row[i]! >= 0) top[i]! += row[i]!;
      else bottom[i]! += row[i]!;
    }
    return base;
  });
  return { bases, top, bottom };
}

/** A stretch of days on which a series is on one side of zero, from its first to its last day. */
export interface Run {
  from: number;
  to: number;
  sign: 1 | -1;
}

/**
 * The stretches of a series between two places. A stretch has the day with
 * nothing before and after it too, where there is one, so that its area starts
 * and ends in a point. Days on which the series is nothing are in no stretch.
 */
export function runs(row: ArrayLike<number>, from = 0, to = row.length - 1): Run[] {
  const out: Run[] = [];
  let i = from;
  while (i <= to) {
    if (row[i] === 0) {
      i++;
      continue;
    }
    const sign = row[i]! > 0 ? 1 : -1;
    let end = i;
    while (end + 1 <= to && row[end + 1]! * sign > 0) end++;
    out.push({ from: i > from && row[i - 1] === 0 ? i - 1 : i, to: end < to && row[end + 1] === 0 ? end + 1 : end, sign });
    i = end + 1;
  }
  return out;
}
