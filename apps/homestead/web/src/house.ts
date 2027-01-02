// How a house is built up: its wings, each with walls and a roof, from the
// plan of its ground floor. A house whose plan isn't drawn is one box.
//
// Everything is in metres from the building's back left corner, as if it
// wasn't turned: x goes to the right, y to the front and z up.
//
// A wing is a convex piece of ground with walls around it and planes above
// it, of which the lowest is its roof. Wings reach into each other, so that
// their roofs meet where they would on a real house. What's inside another
// wing isn't seen.
import { spanOf, type Box, type OpeningShape, type Point, type Shape, type Wall } from "./shapes.ts";

/** z = a·x + b·y + c. */
export type Plane = readonly [a: number, b: number, c: number];

export interface Wing {
  /** Its corners: back left, back right, front right, front left if it's a box. */
  foot: Point[];
  /** For each side of the foot, from that corner to the next: whether it's against another wing. */
  joined: boolean[];
  /** How high the walls are where the roof is lowest. */
  walls: number;
  /** How high its highest point is. */
  top: number;
  roof: Plane[];
  /** The wing that it reaches into, from a line on: where n·p is more than d. There it ends at that one's walls. */
  into?: { foot: Point[]; n: Point; d: number };
}

export interface House {
  wings: Wing[];
  /** Whether it's more than a box, from the plan. */
  followsPlan: boolean;
}

/** A room as it's drawn on the plan. */
export interface RoomShape {
  points: readonly Point[];
  floor: number;
}

type Measured = Pick<Shape, "length" | "width" | "walls" | "roof" | "roofHeight">;

const heightOn = ([a, b, c]: Plane, [x, y]: Point): number => a * x + b * y + c;
export const roofOver = (wing: Wing, at: Point): number => Math.min(...wing.roof.map((plane) => heightOn(plane, at)));

/** What points away from a side, and how far out the side is. */
export function outward(foot: readonly Point[], i: number): { n: Point; d: number } {
  const [p, q] = [foot[i]!, foot[(i + 1) % foot.length]!];
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const n: Point = [(q[1] - p[1]) / length, (p[0] - q[0]) / length];
  return { n, d: n[0] * p[0] + n[1] * p[1] };
}

/** Whether a spot is in a convex piece of ground, and at least so far from its sides. */
export const within = (foot: readonly Point[], [x, y]: Point, by = 0): boolean =>
  foot.every((_, i) => {
    const { n, d } = outward(foot, i);
    return n[0] * x + n[1] * y <= d - by;
  });

/** What's left of a convex piece of ground on one side of a line: where n·p is at most d. */
function cut(points: readonly Point[], n: Point, d: number): Point[] {
  const over = (p: Point) => n[0] * p[0] + n[1] * p[1] - d;
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length]!;
    const [a, b] = [over(p), over(q)];
    const t = a / (a - b);
    return [...(a <= 1e-9 ? [p] : []), ...((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9) ? [[p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as Point] : [])];
  });
}

const areaOf = (points: readonly Point[]): number => points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length]![1] - points[(i + 1) % points.length]![0] * y, 0) / 2;
const boxed = ({ x0, y0, x1, y1 }: Box): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Whether a spot is in any outline, also one that isn't convex. */
function inAny(all: readonly (readonly Point[])[], [x, y]: Point): boolean {
  return all.some((points) => {
    let inside = false;
    for (const [i, p] of points.entries()) {
      const q = points[(i + 1) % points.length]!;
      if (p[1] > y !== q[1] > y && x < p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0])) inside = !inside;
    }
    return inside;
  });
}

// From rooms to ground

/** Lines this close are the two sides of one wall. */
const WALL = 0.35;
/** The least that's a part of a house by itself. Less is a mistake in the plan, or a cupboard that nobody drew. */
const SMALL = { area: 2, across: 0.8 };
/** How high a floor is at least. Walls that are lower than two of them have only an attic above the ground floor. */
const STOREY = 2.2;

/** The lines that walls are on, and for each coordinate the one that it belongs to. */
function lines(all: readonly number[], end: number): { at: number[]; to: (value: number) => number } {
  const at: number[] = [];
  const to = new Map<number, number>();
  let group: number[] = [];
  const close = () => {
    if (group.length === 0) return;
    const line = group.includes(0) ? 0 : group.includes(end) ? end : group.reduce((sum, v) => sum + v, 0) / group.length;
    at.push(line);
    for (const v of group) to.set(v, line);
    group = [];
  };
  for (const v of [...new Set([0, end, ...all.map((v) => Math.min(end, Math.max(0, v)))])].sort((a, b) => a - b)) {
    if (group.length > 0 && v - group[0]! > WALL) close();
    group.push(v);
  }
  close();
  return { at, to: (v) => to.get(Math.min(end, Math.max(0, v))) ?? v };
}

const sides = (points: readonly Point[]) => points.map((p, i) => [p, points[(i + 1) % points.length]!] as const);
const isStraight = ([p, q]: readonly [Point, Point]): boolean => Math.abs(p[0] - q[0]) < 0.02 || Math.abs(p[1] - q[1]) < 0.02;
/** The smallest convex outline around points. */
function around(points: readonly Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (all: readonly Point[]) => {
    const line: Point[] = [];
    for (const r of all) {
      for (;;) {
        const [p, q] = [line.at(-2), line.at(-1)];
        if (!p || !q || (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > 1e-9) break;
        line.pop();
      }
      line.push(r);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/** A room that stands at an angle to the rest of the house. */
const isAskew = (points: readonly Point[]): boolean => {
  const length = (some: (readonly [Point, Point])[]) => some.reduce((sum, [p, q]) => sum + Math.hypot(p[0] - q[0], p[1] - q[1]), 0);
  return length(sides(points).filter(isStraight)) < 0.45 * length(sides(points));
};

interface Ground {
  /** Boxes that don't overlap. The highest come first, and of those the largest. */
  boxes: (Box & { floors: number })[];
  /** How many floors the walls are high. */
  floors: number;
  /** Rooms at an angle. */
  askew: Point[][];
  /** All rooms on the ground floor. */
  rooms: Point[][];
}

/** What the rooms cover, or undefined if they say nothing about the whole house: then only some are drawn. */
function coverOf({ length, width, walls }: Measured, all: readonly RoomShape[]): Ground | undefined {
  const most = Math.max(1, Math.floor(walls / STOREY + 1e-6));
  const rooms = all.filter((r) => r.floor >= 0 && r.floor < most && r.points.length > 2).map((r) => ({ floor: r.floor, points: areaOf(r.points) < 0 ? r.points.toReversed() : [...r.points] }));
  if (!rooms.some((r) => r.floor === 0)) return undefined;
  const upright = rooms.filter((r) => !isAskew(r.points));
  const corners = upright.flatMap((r) => r.points);
  const xs = lines(corners.map((p) => p[0]), length);
  const ys = lines(corners.map((p) => p[1]), width);
  const snapped = (all: typeof rooms) => all.map((r) => ({ ...r, points: r.points.map(([x, y]): Point => [xs.to(x), ys.to(y)]).filter((p, i, all) => p[0] !== all[(i + 1) % all.length]![0] || p[1] !== all[(i + 1) % all.length]![1]) })).filter((r) => r.points.length > 2);
  const straight = snapped(upright);
  const askew = rooms.filter((r) => r.floor === 0 && !upright.includes(r)).map((r) => around(r.points));

  const [columns, rows] = [xs.at.length - 1, ys.at.length - 1];
  const cell = (i: number): Box => ({ x0: xs.at[i % columns]!, y0: ys.at[Math.floor(i / columns)]!, x1: xs.at[(i % columns) + 1]!, y1: ys.at[Math.floor(i / columns) + 1]! });
  const size = ({ x0, y0, x1, y1 }: Box) => (x1 - x0) * (y1 - y0);
  const cells = Array.from({ length: columns * rows }, (_, i) => i);
  const covered = (floor: number): boolean[] => {
    const outlines = straight.filter((r) => r.floor === floor).map((r) => r.points);
    return cells.map((i) => {
      const { x0, y0, x1, y1 } = cell(i);
      const spots = [0.2, 0.5, 0.8].flatMap((a) => [0.2, 0.5, 0.8].map((b): Point => [x0 + (x1 - x0) * a, y0 + (y1 - y0) * b]));
      return spots.filter((p) => inAny(outlines, p)).length >= 3;
    });
  };
  /** Adds what's empty but too small to be outside, or has rooms all around it. */
  const filled = (is: boolean[]): boolean[] => {
    const now = [...is];
    const seen = new Set<number>();
    for (const start of cells) {
      if (now[start] || seen.has(start)) continue;
      const empty = [start];
      seen.add(start);
      let outside = false;
      for (const i of empty) {
        const [c, r] = [i % columns, Math.floor(i / columns)];
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [c2, r2] = [c + dc, r + dr];
          if (c2 < 0 || r2 < 0 || c2 >= columns || r2 >= rows) outside = true;
          else if (!is[r2 * columns + c2] && !seen.has(r2 * columns + c2)) {
            seen.add(r2 * columns + c2);
            empty.push(r2 * columns + c2);
          }
        }
      }
      const box = spanOf(empty.flatMap((i) => boxed(cell(i))))!;
      const area = empty.reduce((sum, i) => sum + size(cell(i)), 0);
      if (!outside || area < SMALL.area || Math.min(box.x1 - box.x0, box.y1 - box.y0) < SMALL.across) for (const i of empty) now[i] = true;
    }
    return now;
  };
  const spanned = (is: boolean[], also: Point[][] = []): Box | undefined => spanOf([...cells.filter((i) => is[i]).flatMap((i) => boxed(cell(i))), ...also.flat()]);
  const reaches = (box: Box | undefined): number => (box ? [box.x0 < 0.5, box.y0 < 0.5, box.x1 > length - 0.5, box.y1 > width - 0.5].filter((side) => side).length : 0);
  const areaIn = (is: boolean[]) => cells.reduce((sum, i) => sum + (is[i] ? size(cell(i)) : 0), 0);

  const below = covered(0);
  if (reaches(spanned(below, askew)) < 4 || areaIn(below) + askew.reduce((sum, p) => sum + Math.abs(areaOf(p)), 0) < 0.45 * length * width) return undefined;
  const ground = filled(below);
  const floors: number[] = ground.map((is) => (is ? 1 : 0));
  // A floor that only some rooms are drawn on says nothing about the others, nor does one that isn't drawn.
  let drawn = 1;
  for (let floor = 1; floor < most; floor++) {
    const above = covered(floor);
    if (reaches(spanned(above)) < 3) {
      if (drawn === floor) break;
      continue;
    }
    const is = filled(above);
    drawn = floor + 1;
    for (const i of cells) if (is[i] && floors[i]! === floor) floors[i] = floor + 1;
  }
  const boxes: Ground["boxes"] = [];
  for (let level = drawn; level > 0; level--) {
    const left = cells.map((i) => floors[i] === level);
    for (;;) {
      const box = largest(left, floors.map((f) => f === level), columns, rows, cell);
      if (!box || boxes.length >= 16) break;
      for (const i of box.cells) left[i] = false;
      if (Math.min(box.x1 - box.x0, box.y1 - box.y0) >= WALL) boxes.push({ x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1, floors: level });
    }
  }
  return { boxes, floors: drawn, askew, rooms: [...straight.filter((r) => r.floor === 0).map((r) => r.points), ...askew] };
}

/** The box with the most that's left. It may be over what isn't, if that's in the house. */
function largest(left: readonly boolean[], inside: readonly boolean[], columns: number, rows: number, cell: (i: number) => Box): (Box & { cells: number[] }) | undefined {
  const size = (i: number): number => (left[i] ? (cell(i).x1 - cell(i).x0) * (cell(i).y1 - cell(i).y0) : 0);
  // What's left above and to the left of each corner, to add up any box at once.
  const sums = Array.from({ length: (columns + 1) * (rows + 1) }, () => 0);
  const upTo = (c: number, r: number) => r * (columns + 1) + c;
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) sums[upTo(c + 1, r + 1)] = size(r * columns + c) + sums[upTo(c, r + 1)]! + sums[upTo(c + 1, r)]! - sums[upTo(c, r)]!;
  let best: { area: number; c0: number; r0: number; c1: number; r1: number } | undefined;
  for (let r0 = 0; r0 < rows; r0++) {
    for (let c0 = 0; c0 < columns; c0++) {
      let most = columns;
      for (let r1 = r0; r1 < rows && inside[r1 * columns + c0]; r1++) {
        let c1 = c0;
        while (c1 + 1 < most && inside[r1 * columns + c1 + 1]) c1++;
        most = c1 + 1;
        // Every width, as the widest may be over more of what isn't left.
        for (; c1 >= c0; c1--) {
          const [a, b] = [cell(r0 * columns + c0), cell(r1 * columns + c1)];
          const fresh = sums[upTo(c1 + 1, r1 + 1)]! - sums[upTo(c0, r1 + 1)]! - sums[upTo(c1 + 1, r0)]! + sums[upTo(c0, r0)]!;
          const area = fresh - 0.01 * (b.x1 - a.x0) * (b.y1 - a.y0);
          if (fresh > 1e-6 && (!best || area > best.area + 1e-6)) best = { area, c0, r0, c1, r1 };
        }
      }
    }
  }
  if (!best) return undefined;
  const { c0, r0, c1, r1 } = best;
  const [a, b] = [cell(r0 * columns + c0), cell(r1 * columns + c1)];
  const cells = Array.from({ length: (r1 - r0 + 1) * (c1 - c0 + 1) }, (_, i) => (r0 + Math.floor(i / (c1 - c0 + 1))) * columns + c0 + (i % (c1 - c0 + 1)));
  return { x0: a.x0, y0: a.y0, x1: b.x1, y1: b.y1, cells };
}

// From ground to wings

/** A box that may stand at an angle: from o, so long along u and so wide along v. */
interface Frame {
  o: Point;
  u: Point;
  v: Point;
  long: number;
  wide: number;
}

interface Part extends Wing {
  frame: Frame;
  /** How much higher the top of its roof is than its walls. */
  rise: number;
  /** Whether the ridge goes along u. Not for a roof without one. */
  ridge: boolean;
}

/** A plane that's so high along a line through p, and rises by so much for each metre along n. */
const rising = (p: Point, n: Point, height: number, by: number): Plane => [n[0] * by, n[1] * by, height - by * (n[0] * p[0] + n[1] * p[1])];
const back = ([x, y]: Point): Point => [-x, -y];
const move = (p: Point, by: Point, length: number): Point => [p[0] + by[0] * length, p[1] + by[1] * length];
const footOf = ({ o, u, v, long, wide }: Frame): Point[] => [o, move(o, u, long), move(move(o, u, long), v, wide), move(o, v, wide)];
const frameOf = ({ x0, y0, x1, y1 }: Box): Frame => ({ o: [x0, y0], u: [1, 0], v: [0, 1], long: x1 - x0, wide: y1 - y0 });
/** The same box, with its ridge along the other side. */
const across = ({ o, u, v, long, wide }: Frame): Frame => ({ o: move(o, u, long), u: v, v: back(u), long: wide, wide: long });

const pair = ({ o, v, wide }: Frame, walls: number, slope: number): Plane[] => [rising(o, v, walls, slope), rising(move(o, v, wide), back(v), walls, slope)];

/** The whole house as one box, or its largest wing. */
function mainPart(frame: Frame, shape: Measured, walls: number): Part {
  const { roof, roofHeight: rise } = shape;
  const foot = footOf(frame);
  const part = { frame, foot, joined: foot.map(() => false), walls };
  if (roof === "flat") return { ...part, rise: 0, top: walls, ridge: false, roof: [[0, 0, walls]] };
  if (roof === "lean-to") return { ...part, rise, top: walls + rise, ridge: false, roof: [rising(move(frame.o, frame.v, frame.wide), back(frame.v), walls, rise / frame.wide)] };
  if (roof === "gable") return { ...part, rise, top: walls + rise, ridge: true, roof: pair(frame, walls, rise / (frame.wide / 2)) };
  const slope = rise / (Math.min(frame.long, frame.wide) / 2);
  return { ...part, rise, top: walls + rise, ridge: true, roof: foot.map((p, i) => rising(p, back(outward(foot, i).n), walls, slope)) };
}

/** The side of a part that's against another, and that other. The longest such side counts. */
function hostOf(foot: readonly Point[], parts: readonly Part[]): { side: number; host: Part } | undefined {
  let best: { side: number; host: Part; length: number } | undefined;
  for (const [side, [p, q]] of sides(foot).entries()) {
    const { n } = outward(foot, side);
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (const host of parts) {
      const spots = [0.1, 0.3, 0.5, 0.7, 0.9].filter((t) => within(host.foot, [p[0] + (q[0] - p[0]) * t + n[0] * 0.1, p[1] + (q[1] - p[1]) * t + n[1] * 0.1]));
      const touching = (length * spots.length) / 5;
      if (spots.length >= 3 && (!best || touching > best.length + 0.01)) best = { side, host, length: touching };
    }
  }
  return best;
}

/** A part that's built onto another. */
function wingOn(host: Part, foot: Point[], side: number, shape: Measured, walls: number, slope: number): Part {
  const way = (a: Point, b: Point): Point => [(b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]), (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1])];
  const length = ([a, b]: readonly [Point, Point]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const inwards = outward(foot, side).n;
  // Into the host, along the wing's own walls if it stands at an angle.
  const walked = sides(foot).filter((s, i) => i !== side && way(...s)[0] * inwards[0] + way(...s)[1] * inwards[1] > 0.6).toSorted((a, b) => length(b) - length(a))[0];
  const n = walked ? way(...walked) : inwards;
  const along: Point = [-n[1], n[0]];
  const reach = (way: Point) => Math.max(...foot.map((c) => way[0] * c[0] + way[1] * c[1])) - Math.min(...foot.map((c) => way[0] * c[0] + way[1] * c[1]));
  const [deep, wide] = [reach(n), reach(along)];
  const least = Math.min(...foot.map((c) => along[0] * c[0] + along[1] * c[1]));
  const far = Math.min(...foot.map((c) => n[0] * c[0] + n[1] * c[1]));
  // The outer end, seen so that the host is straight ahead.
  const o: Point = [along[0] * least + n[0] * far, along[1] * least + n[1] * far];
  const joined = foot.map((_, i) => i === side);
  const low = walls < host.walls - 0.1;
  if (shape.roof === "flat") return { frame: { o, u: along, v: n, long: wide, wide: deep }, foot, joined, walls, top: walls, rise: 0, ridge: false, roof: [[0, 0, walls]] };
  if (shape.roof === "lean-to" || (deep < 0.6 * wide && deep <= 3.5)) {
    // It leans against the host, from under its roof.
    const by = Math.min(0.35, slope || 0.35);
    const high = low ? Math.min(host.walls, walls + deep * by) : host.walls;
    const outer = low ? walls : Math.max(Math.min(2, high), high - deep * by);
    return { frame: { o, u: along, v: n, long: wide, wide: deep }, foot, joined, walls: outer, top: high, rise: high - outer, ridge: false, roof: [rising(o, n, outer, (high - outer) / deep)] };
  }
  const natural = (slope * wide) / 2;
  const rise = low ? natural : Math.max(0.1, Math.min(natural, host.top - walls));
  // Into the host's roof as far as its ridge, where the two meet. Under its walls, or at its gable, it only has to touch.
  const atSide = host.ridge && Math.abs(host.frame.v[0] * n[0] + host.frame.v[1] * n[1]) > 0.5;
  let into = atSide && walls + rise > host.walls ? host.frame.wide / 2 : 0.05;
  const stretched = (by: number): Point[] => foot.flatMap((c, i) => (i === side ? [move(c, n, by)] : i === (side + 1) % foot.length ? [move(c, n, by)] : [c]));
  while (into > 0.1 && !stretched(into).every((c, i) => (i !== side && i !== (side + 1) % foot.length) || within(host.foot, c, -0.1))) into /= 2;
  const frame: Frame = { o: move(o, along, 0), u: n, v: along, long: deep + into, wide };
  const planes = pair(frame, walls, rise / (wide / 2));
  if (shape.roof === "hip") planes.push(rising(o, n, walls, rise / (Math.min(deep * 2, wide) / 2)));
  return { frame, into: { foot: host.foot, ...outward(foot, side) }, foot: stretched(into), joined, walls, top: walls + rise, rise, ridge: true, roof: planes };
}

const kept = new Map<string, House>();

/** A house's wings. rooms are those of the building, on all of its floors. */
export function houseOf(shape: Measured, rooms: readonly RoomShape[] = []): House {
  const key = JSON.stringify([shape.length, shape.width, shape.walls, shape.roof, shape.roofHeight, rooms.map((r) => [r.floor, r.points])]);
  const known = kept.get(key);
  if (known) return known;
  const house = build(shape, rooms);
  if (kept.size > 200) kept.clear();
  kept.set(key, house);
  return house;
}

function build(shape: Measured, rooms: readonly RoomShape[]): House {
  const whole: House = { wings: [mainPart(frameOf({ x0: 0, y0: 0, x1: shape.length, y1: shape.width }), shape, shape.walls)], followsPlan: false };
  const ground = coverOf(shape, rooms);
  const [first, ...others] = ground?.boxes ?? [];
  if (!ground || !first) return whole;
  const size = (box: Box) => (box.x1 - box.x0) * (box.y1 - box.y0);
  const isWhole = size(first) > 0.999 * shape.length * shape.width;

  const high = (floors: number) => (shape.walls * floors) / ground.floors;
  const frame = frameOf(first);
  // The ridge goes along a house that's a box, as its length is measured that way, and otherwise along the largest wing.
  const main = mainPart(!isWhole && shape.roof !== "lean-to" && frame.wide > frame.long + 0.5 ? across(frame) : frame, shape, high(first.floors));
  const slope = shape.roof === "flat" ? 0 : main.rise / ((shape.roof === "hip" ? Math.min(main.frame.long, main.frame.wide) : main.frame.wide) / (shape.roof === "lean-to" ? 1 : 2));
  const parts: Part[] = [main];
  const waiting = [...others.map((box) => ({ foot: boxed(box), walls: high(box.floors) })), ...ground.askew.map((foot) => ({ foot, walls: high(1) }))];
  while (waiting.length > 0) {
    // What's against something that's there already goes first.
    const at = waiting.findIndex((w) => hostOf(w.foot, parts));
    const next = waiting.splice(Math.max(0, at), 1)[0]!;
    const found = at < 0 ? undefined : hostOf(next.foot, parts);
    if (found) parts.push(wingOn(found.host, next.foot, found.side, shape, next.walls, slope));
    else {
      const box = frameOf(spanOf(next.foot)!);
      const alone = box.wide > box.long ? across(box) : box;
      const rise = Math.min(shape.roofHeight, (slope * alone.wide) / 2);
      parts.push({ ...mainPart(alone, { ...shape, roofHeight: rise }, next.walls), foot: next.foot, joined: next.foot.map(() => false) });
    }
  }
  const wings = parts.map((part): Part => cornersCut(part, ground.rooms, shape.roof === "hip" ? slope : 0));
  for (const [i, wing] of wings.entries()) {
    wing.joined = wing.foot.map((p, side) => {
      const q = wing.foot[(side + 1) % wing.foot.length]!;
      const { n } = outward(wing.foot, side);
      const beside: Point = [(p[0] + q[0]) / 2 + n[0] * 0.1, (p[1] + q[1]) / 2 + n[1] * 0.1];
      return wings.some((other, j) => j !== i && within(other.foot, beside));
    });
  }
  return { wings, followsPlan: wings.length > 1 || wings[0]!.foot.length > 4 || !isWhole };
}

/** Takes off the corners that a room with a slanting wall leaves out. */
function cornersCut(part: Part, rooms: readonly Point[][], slope: number): Part {
  let { foot, roof } = part;
  for (const room of rooms) {
    for (const [i, side] of sides(room).entries()) {
      if (isStraight(side)) continue;
      const { n, d } = outward(room, i);
      const off = cut(foot, back(n), -d);
      if (off.length < 3 || areaOf(off) < 0.05) continue;
      const middle: Point = [off.reduce((sum, p) => sum + p[0], 0) / off.length, off.reduce((sum, p) => sum + p[1], 0) / off.length];
      const spots = [middle, ...off.map((p): Point => [(p[0] * 3 + middle[0]) / 4, (p[1] * 3 + middle[1]) / 4])];
      if (spots.some((p) => inAny(rooms, p))) continue;
      foot = cut(foot, n, d);
      if (slope) roof = [...roof, rising(side[0], back(n), part.walls, slope)];
    }
  }
  return { ...part, foot, roof };
}

// Where doors and windows are

const FACING: Record<Wall, Point> = { front: [0, 1], back: [0, -1], left: [-1, 0], right: [1, 0] };

export interface WallSpot {
  /** The middle of what's in the wall, on the ground. */
  at: Point;
  /** Along the wall, as seen from above: to the right, or to the front. */
  along: Point;
  /** What points out of the wall. */
  n: Point;
  /** From where to where the wall goes, measured from that middle. */
  from: number;
  to: number;
}

const isIn = (wing: Wing, at: Point, z: number): boolean => within(wing.foot, at, 1e-3) && z < roofOver(wing, at) - 1e-3;

/** The spot with only as much of its wall as no other wing covers at that height. */
function uncovered(house: House, spot: WallSpot, z: number): WallSpot {
  let { from, to } = spot;
  const out = move(spot.at, spot.n, 0.05);
  for (const wing of house.wings) {
    const meets = wing.foot.flatMap((_, i) => {
      const { n, d } = outward(wing.foot, i);
      const towards = n[0] * spot.along[0] + n[1] * spot.along[1];
      return Math.abs(towards) > 1e-6 ? [(d - n[0] * out[0] - n[1] * out[1]) / towards] : [];
    });
    for (const t of meets) {
      if (t > 0 && t < to && isIn(wing, move(out, spot.along, t + 0.02), z)) to = t;
      if (t < 0 && t > from && isIn(wing, move(out, spot.along, t - 0.02), z)) from = t;
    }
  }
  return { ...spot, from, to };
}

/**
 * The wall that a door or a window is in. If several walls face the same way,
 * it's the one that's nearest to where it was put, or else the outermost one
 * that's high enough.
 */
export function wallFor(house: House, o: Pick<OpeningShape, "wall" | "x" | "y" | "up" | "height">): WallSpot | undefined {
  if (!o.wall) return undefined;
  const way = FACING[o.wall];
  const along: Point = o.wall === "front" || o.wall === "back" ? [1, 0] : [0, 1];
  const [where, deep] = along[0] ? [o.x, o.y] : [o.y, o.x];
  const z = o.up + o.height / 2;
  // The middle of the building is what it is if nobody said.
  const box = spanOf(house.wings.flatMap((wing) => wing.foot))!;
  const said = Math.abs(deep - (along[0] ? box.y0 + box.y1 : box.x0 + box.x1) / 2) > 0.01;
  const found = house.wings.flatMap((wing) =>
    sides(wing.foot).flatMap(([p, q], i) => {
      const { n } = outward(wing.foot, i);
      if (n[0] * way[0] + n[1] * way[1] < 0.6) return [];
      const [a, b] = [p, q].map((c) => c[0] * along[0] + c[1] * along[1]).sort((a, b) => a - b) as [number, number];
      const inside = Math.min(b - 0.01, Math.max(a + 0.01, where));
      const [pa, qa] = [p[0] * along[0] + p[1] * along[1], q[0] * along[0] + q[1] * along[1]];
      const t = (inside - pa) / (qa - pa);
      const at: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const ways: Point = qa > pa ? [(q[0] - p[0]) / length, (q[1] - p[1]) / length] : [(p[0] - q[0]) / length, (p[1] - q[1]) / length];
      const out: Point = [at[0] + n[0] * 0.05, at[1] + n[1] * 0.05];
      const part = length / (b - a);
      return [{
        spot: { at, along: ways, n, from: (a - inside) * part, to: (b - inside) * part },
        off: Math.abs(inside - where),
        out: at[0] * way[0] + at[1] * way[1],
        depth: along[0] ? at[1] : at[0],
        open: house.wings.every((w) => !isIn(w, out, z)),
        high: z < roofOver(wing, at),
      }];
    }),
  );
  const best = (all: typeof found) => {
    const here = all.filter((f) => f.off < 0.05);
    const put = said ? here.filter((f) => Math.abs(f.depth - deep) < 0.6) : [];
    return (put.length > 0 ? put : here).toSorted((a, b) => b.out - a.out)[0];
  };
  const visible = found.filter((f) => f.open);
  const spot = (best(visible.filter((f) => f.high)) ?? best(visible) ?? found.toSorted((a, b) => a.off - b.off || b.out - a.out)[0])?.spot;
  return spot && uncovered(house, spot, z);
}

/** The outer walls as they stand on the ground. */
export function outerWalls(house: House): { from: Point; to: Point; n: Point }[] {
  return house.wings.flatMap((wing, w) =>
    sides(wing.foot).flatMap(([p, q], i) => {
      const { n } = outward(wing.foot, i);
      const at = (t: number): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 0.01) return [];
      // Where another wing begins or ends.
      const ends = new Set<number>([0, 1]);
      for (const [o, other] of house.wings.entries()) {
        if (o === w) continue;
        for (let j = 0; j < other.foot.length; j++) {
          const side = outward(other.foot, j);
          const [a, b] = [p, q].map((c) => side.n[0] * c[0] + side.n[1] * c[1] - side.d) as [number, number];
          if (Math.abs(a - b) > 1e-6 && a / (a - b) > 1e-6 && a / (a - b) < 1 - 1e-6) ends.add(a / (a - b));
        }
      }
      const cuts = [...ends].sort((a, b) => a - b);
      const walls: { from: Point; to: Point; n: Point }[] = [];
      for (const [k, t] of cuts.slice(0, -1).entries()) {
        const to = cuts[k + 1]!;
        const middle = at((t + to) / 2);
        const open = house.wings.every((other, o) => o === w || !within(other.foot, move(middle, n, 0.03)));
        // Wings that are in line have a stretch of wall in common.
        const twice = house.wings.slice(0, w).some((other) => within(other.foot, move(middle, n, -0.03)));
        if (!open || twice || (to - t) * length < 0.01) continue;
        const last = walls.at(-1);
        if (last && Math.hypot(last.to[0] - at(t)[0], last.to[1] - at(t)[1]) < 1e-6) last.to = at(to);
        else walls.push({ from: at(t), to: at(to), n });
      }
      return walls;
    }),
  );
}

/** The outline of a house from above. There's one for each part that stands by itself. */
export function outlineOf(house: House): Point[][] {
  const left = outerWalls(house);
  const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;
  const outlines: Point[][] = [];
  for (let wall = left.shift(); wall; wall = left.shift()) {
    const points: Point[] = [wall.from];
    let { to, n } = wall;
    for (;;) {
      const at = left.findIndex((w) => near(w.from, to));
      const next = at < 0 ? undefined : left.splice(at, 1)[0]!;
      // Walls in one line have no corner between them.
      if (!next || n[0] * next.n[0] + n[1] * next.n[1] < 0.999) points.push(to);
      if (!next) break;
      ({ to, n } = next);
    }
    if (points.length > 2 && near(points[0]!, points.at(-1)!)) points.pop();
    if (points.length > 2) outlines.push(points);
  }
  return outlines;
}
