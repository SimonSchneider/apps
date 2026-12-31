// The d of an SVG path, from numbers in pixels. A tenth of a pixel is as exact as anything needs, and keeps the text short.
import { type Base, runs } from "./stack.ts";

const px = (n: number): number => Math.round(n * 10) / 10;

/** A line through points, from one place to another. Empty for fewer than two points. */
export function linePath(xs: ArrayLike<number>, ys: ArrayLike<number>, from = 0, to = xs.length - 1): string {
  if (to <= from) return "";
  let d = "";
  for (let i = from; i <= to; i++) d += `${i === from ? "M" : "L"}${px(xs[i]!)} ${px(ys[i]!)}`;
  return d;
}

/** The area between two lines over the same points, such as a band between its bounds. */
export function areaPath(xs: ArrayLike<number>, upper: ArrayLike<number>, lower: ArrayLike<number>, from = 0, to = xs.length - 1): string {
  if (to <= from) return "";
  let d = linePath(xs, upper, from, to);
  for (let i = to; i >= from; i--) d += `L${px(xs[i]!)} ${px(lower[i]!)}`;
  return `${d}Z`;
}

/**
 * The area of one series in a stack, from one place to another: one closed
 * shape for each stretch on one side of zero. `y` turns a value into pixels.
 */
export function stackPath(xs: ArrayLike<number>, row: ArrayLike<number>, base: Base, y: (value: number) => number, from = 0, to = row.length - 1): string {
  let d = "";
  for (const run of runs(row, from, to)) {
    const inner = run.sign > 0 ? base.up : base.down;
    const value = (i: number) => (row[i]! * run.sign > 0 ? row[i]! : 0);
    for (let i = run.from; i <= run.to; i++) d += `${i === run.from ? "M" : "L"}${px(xs[i]!)} ${px(y(inner[i]! + value(i)))}`;
    for (let i = run.to; i >= run.from; i--) d += `L${px(xs[i]!)} ${px(y(inner[i]!))}`;
    d += "Z";
  }
  return d;
}
