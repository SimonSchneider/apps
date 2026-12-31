// Where everything goes in a chart over time of some size: the areas of a
// stack or the lines, their bands, the axes, and the dates that are marked.
// Nothing here draws, so it can be tested.
import { type Day, dateOf } from "../../calc/day.ts";
import { axisAmounts } from "../format.ts";
import { type Paint, paint } from "./colors.ts";
import { type Measure, estimate } from "./measure.ts";
import { areaPath, linePath, stackPath } from "./path.ts";
import { type Joined, type Point, indexAt, join, pointAt, thin, unionDays } from "./points.ts";
import { type Scale, linear, niceTicks, tickCount, timeTicks } from "./scale.ts";
import { columns, sample, stack, withCrossings } from "./stack.ts";

/** One group of a chart over time: an account type, an account, or the total. */
export interface TimeSeries {
  id: string;
  name: string;
  /** The color chosen for it, as #rrggbb. Without one it gets one of the chart's own. */
  color?: string | null;
  /**
   * The paint it has everywhere else, in place of `color`: `paintOf` of
   * ui/fields for an Account Type, so that its line has the color of its dot
   * in a list also when none was chosen for it.
   */
  paint?: Paint;
  /** What was, oldest first. */
  history: readonly Point[];
  /** What is expected, oldest first: the mean or the median, with `lo` and `hi` where there is a band. */
  forecast?: readonly Point[];
  /**
   * Other runs of the same forecast, each oldest first: drawn as faint lines
   * in its color, in a chart of lines, to show how much a result moves from
   * one run to the next.
   */
  others?: readonly (readonly Point[])[];
}

/** A date with a line down the chart: a Special Date or an Event. */
export interface Marker {
  day: Day;
  name: string;
  color?: string | null;
  /** Where its name goes. pefigo names Special Dates above the chart and Events below it. */
  row?: "top" | "bottom";
}

export type TimeMode = "stacked" | "lines";

export interface TimeInput {
  series: readonly TimeSeries[];
  /** The ids of the series that aren't shown. */
  hidden?: ReadonlySet<string>;
  mode: TimeMode;
  /** The forecast of the sum of all series, for its band. */
  total?: readonly Point[];
  /** In the order in which they get a label while there is room. */
  markers?: readonly Marker[];
  today?: Day;
  from?: Day;
  to?: Day;
  /** In a chart of lines: the amounts shown start at the lowest one instead of at zero, to tell lines apart that are close together far from it. */
  close?: boolean;
  width: number;
  height: number;
  currency?: string;
  measure?: Measure;
}

/** A series as the chart draws it. */
export interface Drawn {
  id: string;
  name: string;
  /** Its place among all series. */
  index: number;
  paint: Paint;
  joined: Joined;
  others: readonly (readonly Point[])[];
}

export interface TimeLine {
  series: Drawn;
  past: string;
  future: string;
  band: string;
  /** The other runs, one path each. */
  others: string[];
}

export interface TimeArea {
  series: Drawn;
  past: string;
  future: string;
}

export interface PlacedMarker {
  x: number;
  day: Day;
  name: string;
  color?: string | null;
  row: "top" | "bottom";
  today: boolean;
  /** Where its name starts, and on which of the two lines of its row. None if there's no room. */
  label?: { x: number; y: number };
  /** Where its line ends: at its name, or at the edge of the plot. */
  y1: number;
  y2: number;
}

export interface EndLabel {
  series: Drawn;
  y: number;
}

export interface TimeLayout {
  plot: { left: number; right: number; top: number; bottom: number };
  x: Scale;
  y: Scale;
  from: Day;
  to: Day;
  yTicks: { y: number; label: string; zero: boolean }[];
  xTicks: { x: number; label: string }[];
  /** The series that are shown. */
  drawn: Drawn[];
  areas: TimeArea[];
  lines: TimeLine[];
  /** The sum of a stack, as a line. */
  net?: { past: string; future: string };
  /** The band around the sum. */
  band: string;
  markers: PlacedMarker[];
  endLabels: EndLabel[];
  /** Every day with a point, which the crosshair snaps to. */
  days: number[];
}

export const TICK_SIZE = 11;
const LABEL_LINE = 14;
/** From this width on, series are named at their right ends. */
const WIDE = 560;

/** The series with their history and forecast joined, which doesn't depend on the size. */
export function prepare(series: readonly TimeSeries[]): Drawn[] {
  return series.map((s, index) => ({ id: s.id, name: s.name, index, paint: s.paint ?? paint(index, s.color), joined: join(s.history, s.forecast), others: s.others ?? [] }));
}

/** The time that the series cover, unless the screen says from when to when. */
export function extent(drawn: readonly Drawn[], from?: Day, to?: Day): [Day, Day] {
  const firsts = drawn.flatMap((s) => (s.joined.points.length ? [s.joined.points[0]!.day] : []));
  const lasts = drawn.flatMap((s) => (s.joined.points.length ? [s.joined.points.at(-1)!.day] : []));
  let [a, b] = [from ?? (firsts.length ? Math.min(...firsts) : 0), to ?? (lasts.length ? Math.max(...lasts) : 0)];
  if (b < a) b = a;
  // A single day gets a month around it.
  if (a === b) [a, b] = [a - 15, b + 15];
  return [a, b];
}

/** The sum of the series on a day. */
export function sumAt(drawn: readonly Drawn[], day: number): number {
  let sum = 0;
  for (const s of drawn) sum += pointAt(s.joined.points, day)?.value ?? 0;
  return sum;
}

export function layoutTime(input: TimeInput, all: readonly Drawn[] = prepare(input.series)): TimeLayout {
  const { width, height, mode, hidden } = input;
  const measure = input.measure ?? estimate;
  const drawn = all.filter((s) => !hidden?.has(s.id));
  const [from, to] = extent(drawn.length ? drawn : all, input.from, input.to);
  const markers = (input.markers ?? []).filter((m) => m.day >= from && m.day <= to);
  const today = input.today !== undefined && input.today >= from && input.today <= to ? input.today : undefined;
  const days = unionDays(drawn.map((s) => s.joined.points), from, to);

  // Where the forecast takes over in a stack: the earliest day on which one does.
  const starts = drawn.flatMap((s) => (s.joined.split + 1 < s.joined.points.length ? [s.joined.points[Math.max(0, s.joined.split)]!.day] : []));
  const start = starts.length ? Math.min(...starts) : Infinity;
  const showBand = mode === "stacked" && drawn.length === all.length && !!input.total?.some((p) => p.lo !== undefined);
  const totalBand = showBand ? thin(input.total!, Math.max(from, start), to, Math.max(1, Math.floor(width))) : [];

  // The stack on its days, which is also what says how high the chart reaches.
  let stacked: { days: number[]; rows: Float64Array[] } = { days: [], rows: [] };
  let [low, high] = [0, 0];
  if (mode === "stacked") {
    // A series that goes on outside the range is drawn up to the edge, not only to its last point inside.
    const beyond = (edge: Day) => drawn.some((s) => s.joined.points.length > 1 && s.joined.points[0]!.day < edge && s.joined.points.at(-1)!.day > edge);
    const keep = [...(Number.isFinite(start) ? [start] : []), ...[from, to].filter(beyond)];
    const on = columns(mergeDay(days, keep), from, to, Math.max(2, Math.floor(width / 1.5)), keep);
    stacked = withCrossings(on, drawn.map((s) => sample(s.joined.points, on)));
    const { top, bottom } = stack(stacked.rows);
    [low, high] = [Math.min(0, ...bottom), Math.max(0, ...top)];
    for (const p of totalBand) [low, high] = [Math.min(low, p.lo ?? p.value), Math.max(high, p.hi ?? p.value)];
  } else {
    if (input.close) [low, high] = [Infinity, -Infinity];
    for (const s of drawn) {
      const { points } = s.joined;
      for (let i = Math.max(0, indexAt(points, from)); i < points.length && points[i]!.day <= to; i++) {
        const p = points[i]!;
        [low, high] = [Math.min(low, p.lo ?? p.value, p.value), Math.max(high, p.hi ?? p.value, p.value)];
      }
      for (const other of s.others) {
        for (let i = Math.max(0, indexAt(other, from)); i < other.length && other[i]!.day <= to; i++) [low, high] = [Math.min(low, other[i]!.value), Math.max(high, other[i]!.value)];
      }
    }
  }

  if (low > high) [low, high] = [0, 0];

  // The room around the plot: names of dates above and below, amounts on the left, names of series on the right.
  const tops = markers.filter((m) => m.row !== "bottom").length + (today === undefined ? 0 : 1);
  const bottoms = markers.filter((m) => m.row === "bottom").length;
  const top = 6 + Math.min(2, tops) * LABEL_LINE;
  const bottom = height - 20 - Math.min(2, bottoms) * LABEL_LINE;
  const ticks = niceTicks(low, high, tickCount(bottom - top, 44));
  // A whole step of empty room for a small debt squeezes everything else: there the axis ends at the values instead of on a line.
  const step = ticks[1]! - ticks[0]!;
  const pad = (high - low) * 0.03;
  let [floor, ceiling] = [ticks[0]!, ticks.at(-1)!];
  if (ticks.length > 2 && low - floor > step * 0.75) {
    ticks.shift();
    floor = low - pad;
  }
  if (ticks.length > 2 && ceiling - high > step * 0.75) {
    ticks.pop();
    ceiling = high + pad;
  }
  const format = axisAmounts(ticks, input.currency);
  const labels = ticks.map(format);
  const left = Math.ceil(Math.max(24, ...labels.map((l) => measure(l, TICK_SIZE))) + 8);
  const ends = width >= WIDE && drawn.length > 1;
  const right = width - (ends ? Math.min(150, Math.ceil(Math.max(...drawn.map((s) => measure(s.name, TICK_SIZE)))) + 16) : 10);
  const x = linear(from, to, left, right);
  const y = linear(floor, ceiling, bottom, top);

  const layout: TimeLayout = {
    plot: { left, right, top, bottom },
    x,
    y,
    from,
    to,
    yTicks: ticks.map((v, i) => ({ y: y(v), label: labels[i]!, zero: v === 0 })),
    xTicks: timeTicks(from, to, right - left).map((t) => ({ x: x(t.day), label: t.label })),
    drawn,
    areas: [],
    lines: [],
    band: "",
    markers: [],
    endLabels: [],
    days,
  };
  if (right - left < 20 || bottom - top < 20) return layout;

  const endAt: { series: Drawn; y: number; room: number }[] = [];
  if (mode === "stacked") {
    const xs = stacked.days.map(x);
    const split = Number.isFinite(start) ? stacked.days.indexOf(start) : xs.length - 1;
    const { bases, top: tops, bottom: bottoms } = stack(stacked.rows);
    const last = xs.length - 1;
    drawn.forEach((series, k) => {
      const [row, base] = [stacked.rows[k]!, bases[k]!];
      layout.areas.push({ series, past: stackPath(xs, row, base, y, 0, split), future: stackPath(xs, row, base, y, split, last) });
      const inner = row[last]! >= 0 ? base.up[last]! : base.down[last]!;
      endAt.push({ series, y: y(inner + row[last]! / 2), room: Math.abs(y(inner + row[last]!) - y(inner)) });
    });
    const net = Array.from(tops, (t, i) => y(t + bottoms[i]!));
    layout.net = { past: linePath(xs, net, 0, split), future: linePath(xs, net, split, last) };
    if (totalBand.length) {
      // The band opens where the forecast starts, at the sum on that day.
      const open = Number.isFinite(start) && totalBand[0]!.day > start ? [{ day: start, value: 0, lo: sumAt(drawn, start), hi: sumAt(drawn, start) }] : [];
      layout.band = bandPath([...open, ...totalBand], x, y);
    }
  } else {
    // A line is two pixels wide, so a column of one and a half shows all there is to see.
    const count = Math.max(1, Math.floor((right - left) / 1.5));
    for (const series of drawn) {
      const { points, split } = series.joined;
      const past = thin(points.slice(0, split + 1), from, to, count);
      const future = split + 1 < points.length ? thin(points.slice(Math.max(0, split)), from, to, count) : [];
      const path = (ps: Point[]) => linePath(ps.map((p) => x(p.day)), ps.map((p) => y(p.value)));
      // Another run starts where the history ends, as the forecast does.
      const from0 = split >= 0 ? [points[split]!] : [];
      const others = series.others.map((other) => path(thin([...from0, ...other], from, to, count)));
      layout.lines.push({ series, past: path(past), future: path(future), band: future.some((p) => p.lo !== undefined) ? bandPath(future, x, y) : "", others });
      const end = pointAt(points, Math.min(to, points.at(-1)?.day ?? to));
      if (end && end.day >= to - (to - from) * 0.02) endAt.push({ series, y: y(end.value), room: LABEL_LINE });
    }
  }

  layout.markers = placeMarkers(markers, today, layout, width, measure);
  if (ends) {
    // Names that would touch are left to the legend: moving them apart would take them off their lines.
    const taken: number[] = [];
    for (const end of endAt) {
      if (end.room < LABEL_LINE - 1 || end.y < top || end.y > bottom || taken.some((t) => Math.abs(t - end.y) < LABEL_LINE)) continue;
      taken.push(end.y);
      layout.endLabels.push({ series: end.series, y: end.y });
    }
  }
  return layout;
}

/** Days in order, with some more that must be among them. */
function mergeDay(days: readonly number[], more: readonly number[]): number[] {
  const extra = more.filter((d) => !days.includes(d));
  return extra.length ? [...days, ...extra].sort((a, b) => a - b) : days.slice();
}

/** The area between the bounds of points. One without bounds is where the band opens, at its value. */
function bandPath(points: readonly Point[], x: Scale, y: Scale): string {
  const xs = points.map((p) => x(p.day));
  return areaPath(xs, points.map((p) => y(p.hi ?? p.value)), points.map((p) => y(p.lo ?? p.value)));
}

/**
 * Today and the dates that are marked, with a name for those that there's room
 * for: two lines of names above the plot and two below. Today comes first, and
 * then the order they were given in.
 */
function placeMarkers(markers: readonly Marker[], today: Day | undefined, layout: TimeLayout, width: number, measure: Measure): PlacedMarker[] {
  const { plot, x } = layout;
  const taken = { top: [[], []] as [number, number][][], bottom: [[], []] as [number, number][][] };
  const all = [...(today === undefined ? [] : [{ day: today, name: "Today", today: true }]), ...markers.map((m) => ({ ...m, today: false }))];
  return all
    .map((m): PlacedMarker => {
      const row = "row" in m && m.row === "bottom" ? "bottom" : "top";
      const at = x(m.day);
      // The dot of its color, then the name.
      const w = measure(m.name, TICK_SIZE) + (m.today ? 0 : 9);
      const placed: PlacedMarker = { x: at, day: m.day, name: m.name, color: "color" in m ? m.color : undefined, row, today: m.today, y1: plot.top, y2: plot.bottom };
      // Above or below its line if that is free, or else next to it, on the first of the two lines of names with room.
      const starts = [at - w / 2, at - 3, at - w + 3].map((start) => Math.min(Math.max(2, start), width - w - 2));
      const free = (spans: [number, number][], start: number) => spans.every(([a, b]) => start > b + 8 || start + w < a - 8);
      const found = taken[row].flatMap((spans, line) => starts.filter((start) => free(spans, start)).map((start) => ({ line, start })))[0];
      if (!found || width < w + 4) return placed;
      const { line, start } = found;
      taken[row][line]!.push([start, start + w]);
      if (row === "top") {
        placed.label = { x: start, y: plot.top - 5 - line * LABEL_LINE };
        placed.y1 = plot.top - 2 - line * LABEL_LINE;
      } else {
        placed.label = { x: start, y: plot.bottom + 31 + line * LABEL_LINE };
      }
      return placed;
    })
    .sort((a, b) => Number(b.today) - Number(a.today) || a.day - b.day);
}

/** What a series, and the sum, are on a day: for the readout, the legend and the table. */
export interface Reading {
  day: number;
  date: string;
  values: { series: Drawn; point: Point | undefined }[];
  sum: number;
  /** The band around the sum, if all series are shown. */
  band?: { lo: number; hi: number };
  markers: string[];
}

export function readingAt(layout: TimeLayout, day: number, total?: readonly Point[], complete = true): Reading {
  const values = layout.drawn.map((series) => ({ series, point: pointAt(series.joined.points, day) }));
  const t = complete && total ? pointAt(total, day) : undefined;
  return {
    day,
    date: dateOf(Math.round(day)),
    values,
    sum: values.reduce((sum, v) => sum + (v.point?.value ?? 0), 0),
    ...(t?.lo !== undefined && t.hi !== undefined && { band: { lo: t.lo, hi: t.hi } }),
    markers: layout.markers.filter((m) => !m.today && m.day === Math.round(day)).map((m) => m.name),
  };
}
