// Scales and ticks: where a value or a day is in pixels, and which of them get a label.
import { type Day, fromParts, parts } from "../../calc/day.ts";
import { monthName } from "../format.ts";

/** From values to pixels in a straight line, and back. */
export interface Scale {
  (value: number): number;
  invert(px: number): number;
}

export function linear(d0: number, d1: number, r0: number, r1: number): Scale {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const scale = (value: number) => r0 + (value - d0) * k;
  scale.invert = (px: number) => (k === 0 ? d0 : d0 + (px - r0) / k);
  return scale;
}

/** How many ticks fit along a length with at least `gap` pixels between them. Never fewer than two. */
export function tickCount(length: number, gap: number): number {
  return Math.max(2, Math.floor(length / gap));
}

/**
 * Round numbers that cover lo to hi, about `count` steps of 1, 2, 2.5 or 5
 * times a power of ten. The first is at or below lo and the last at or above
 * hi, so they are the ends of the axis as well.
 */
export function niceTicks(lo: number, hi: number, count: number): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) [lo, hi] = lo === 0 ? [0, 1] : [Math.min(lo, 0), Math.max(hi, 0)];
  const raw = (hi - lo) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw - power * 1e-9) ?? 10) * power;
  const [first, last] = [Math.floor(lo / step + 1e-9), Math.ceil(hi / step - 1e-9)];
  const ticks: number[] = [];
  // Multiplying an integer keeps 0.1 + 0.2 out of the labels.
  for (let i = first; i <= last; i++) ticks.push(Number((i * step).toPrecision(12)));
  return ticks;
}

/**
 * An axis that ends close to the values from lo to hi, and the round numbers
 * on it. Up to the next round number there can be almost a whole step, which
 * is a large part of a low chart. So the axis ends on one only when that is
 * as near as the little room that it otherwise leaves. Steps are smaller than
 * asked for when fewer than three numbers would be left.
 */
export function closeTicks(lo: number, hi: number, count: number): { ticks: number[]; floor: number; ceiling: number } {
  const room = (hi - lo) * 0.03;
  for (let n = count; ; n++) {
    const ticks = niceTicks(lo, hi, n);
    const [first, last] = [ticks[0]!, ticks.at(-1)!];
    if (!(room > 0) || !Number.isFinite(room)) return { ticks, floor: first, ceiling: last };
    const [floor, ceiling] = [Math.max(first, lo - room), Math.min(last, hi + room)];
    const on = ticks.filter((t) => t >= floor && t <= ceiling);
    if (on.length >= 3) return { ticks: on, floor, ceiling };
  }
}

export interface TimeTick {
  day: Day;
  label: string;
}

const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600];
const DAY_STEPS = [1, 2, 7, 14];

/**
 * Labels along time that fit a width, with at least `gap` pixels between them:
 * years where there's room for no more, else months with the year in place of
 * January, and days for a range of a few weeks.
 */
export function timeTicks(from: Day, to: Day, width: number, gap = 56): TimeTick[] {
  if (!(to > from) || width <= 0) return [];
  const fits = (n: number) => n * gap <= width;
  if (to - from <= 62) {
    const step = DAY_STEPS.find((s) => fits((to - from) / s)) ?? 31;
    const ticks: TimeTick[] = [];
    for (let day = Math.ceil(from / step) * step; day <= to; day += step) {
      const p = parts(day);
      ticks.push({ day, label: `${p.day}\u00a0${monthName(p.month, true)}` });
    }
    return ticks;
  }
  const index = (day: Day) => {
    const p = parts(day);
    return p.year * 12 + p.month - 1;
  };
  const [first, last] = [index(from), index(to)];
  const step = MONTH_STEPS.find((s) => fits((last - first) / s)) ?? 1200;
  const ticks: TimeTick[] = [];
  for (let i = Math.ceil(first / step) * step; i <= last; i += step) {
    const day = fromParts(Math.floor(i / 12), (i % 12) + 1, 1);
    if (day < from) continue;
    const [year, month] = [Math.floor(i / 12), (i % 12) + 1];
    ticks.push({ day, label: step >= 12 || month === 1 ? String(year) : monthName(month, true) });
  }
  // Months of one year only: say which year on the first of them.
  const head = ticks[0];
  if (head && step < 12 && !ticks.some((t) => /^\d/.test(t.label))) head.label += `\u00a0${parts(head.day).year}`;
  return ticks;
}
