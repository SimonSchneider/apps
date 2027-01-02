// Draws the map as a model seen from above at an angle, from the shapes in
// shapes.ts. It only works out what goes where, in metres. ui/map.tsx puts it
// on the screen.
//
// Someone looks at the plot from the southeast corner, or from another one
// after turning it. A step to the east goes down to the right, a step to the
// south goes down to the left, and a step up goes up.
import { outerWalls, outward, roofOver, wallFor, within, type House, type Plane, type Wing } from "./house.ts";
import type { Drawn, Plot } from "./plot.ts";
import { corners, GROUNDS, grown, onPlot, spanOf, type Box, type GroundShape, type Paint, type Point, type RoofPaint } from "./shapes.ts";

type Solid = readonly [x: number, y: number, z: number];

/** Something to draw: a filled area, or a line if it has no fill. */
export interface Stroke {
  points: Point[];
  fill?: string;
  /** What's on the ground gets its color from the style sheet, which has others for the dark. */
  ground?: string;
  stroke?: string;
  /** In pixels. */
  width?: number;
  /** In metres, for what's as wide as it is in the world. */
  span?: number;
}

/** A building or something else that stands on the ground. */
export interface Standing {
  /** The place's id, for a building. */
  id?: string;
  strokes: Stroke[];
  /** The middle of its top, where its name goes. */
  top: Point;
}

export interface Scene {
  /** What lies on the ground, the lowest first. */
  ground: (Stroke & { of: GroundShape })[];
  /** The farthest first. */
  standing: Standing[];
  /** Where a spot on the plot is in the drawing. */
  at: (point: Point, up?: number) => Point;
  /** What should be in view. */
  frame: Box;
}

const ACROSS = Math.cos(Math.PI / 6);
const project = ([x, y, z]: Solid): Point => [(x - y) * ACROSS, (x + y) / 2 - z];

/** Has the plot be seen from another corner: quarter turns, clockwise. */
function quarter([x, y]: Point, turns: number): Point {
  for (let i = ((turns % 4) + 4) % 4; i > 0; i--) [x, y] = [-y, x];
  return [x, y];
}

const WALL_COLORS: Record<Paint, { light: string; dark: string; trim: string }> = {
  red: { light: "#a8402e", dark: "#8c2f1f", trim: "#ffffff" },
  yellow: { light: "#e3bd6a", dark: "#c9a04d", trim: "#ffffff" },
  white: { light: "#f4f3ee", dark: "#d9d8d1", trim: "#b9bbb5" },
  grey: { light: "#a9adad", dark: "#8c9192", trim: "#ffffff" },
  wood: { light: "#b08a62", dark: "#94714d", trim: "#7a5b3c" },
  green: { light: "#6f8a6a", dark: "#587155", trim: "#ffffff" },
  blue: { light: "#7f9db3", dark: "#66849a", trim: "#ffffff" },
  black: { light: "#4a4643", dark: "#383533", trim: "#6b6560" },
};
const ROOF_COLORS: Record<RoofPaint, { light: string; dark: string }> = {
  grey: { light: "#4d545a", dark: "#3a4045" },
  black: { light: "#34373a", dark: "#25282a" },
  tiles: { light: "#b3644a", dark: "#8f4c37" },
  green: { light: "#58705f", dark: "#435849" },
  light: { light: "#a5abaf", dark: "#868d92" },
};
const GLASS = "#d3e0e8";
const DOOR = "#f3f1ea";

/** A color between two: 0 is the first. */
function mix(a: string, b: string, share: number): string {
  const part = (color: string, i: number) => parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(part(a, i) + (part(b, i) - part(a, i)) * share).toString(16).padStart(2, "0")).join("")}`;
}

/** The light comes from the left: 1 for what faces it, 0 for what faces away. */
const lightOn = ([nx, ny]: Point): number => {
  const length = Math.hypot(nx, ny);
  return length < 1e-9 ? 1 : Math.min(1, Math.max(0, 0.5 + (ny - nx) / length / Math.SQRT2));
};

/** What's perpendicular to a flat face, upwards. */
function normal([a, b, c]: readonly Solid[]): Solid {
  const [u, v] = [[b![0] - a![0], b![1] - a![1], b![2] - a![2]], [c![0] - a![0], c![1] - a![1], c![2] - a![2]]] as const;
  const n: Solid = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  return n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
}

// Buildings. Everything that has a surface is a flat face, and a face only
// touches the others at its edges, as what's inside a wing is cut away. So of
// two that cover each other, one is nearer wherever they do.

interface Face {
  /** In the building: two points for a line. */
  points: Solid[];
  /** How it's drawn, except for where. */
  look: Omit<Stroke, "points">;
}

/** Where a face is at most 0, and where it's more. */
function split(points: readonly Solid[], over: (p: Solid) => number): [Solid[], Solid[]] {
  const [under, above]: [Solid[], Solid[]] = [[], []];
  const last = points.length === 2 ? 1 : points.length;
  for (const [i, p] of points.entries()) {
    const a = over(p);
    if (a <= 1e-4) under.push(p);
    if (a >= -1e-4) above.push(p);
    if (i >= last) break;
    const q = points[(i + 1) % points.length]!;
    const b = over(q);
    if ((a < -1e-4 && b > 1e-4) || (a > 1e-4 && b < -1e-4)) {
      const t = a / (a - b);
      const at: Solid = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      under.push(at);
      above.push(at);
    }
  }
  return [under, above];
}

/** Whether there's anything to see of a face. */
function isThere(points: readonly Solid[], line: boolean): boolean {
  const [a, ...rest] = points;
  if (!a) return false;
  const away = (p: Solid): Solid => [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const size = (p: Solid) => Math.hypot(...p);
  if (line) return rest.some((p) => size(away(p)) > 0.01);
  let sum: Solid = [0, 0, 0];
  for (let i = 1; i < rest.length; i++) {
    const [u, v] = [away(rest[i - 1]!), away(rest[i]!)];
    sum = [sum[0] + u[1] * v[2] - u[2] * v[1], sum[1] + u[2] * v[0] - u[0] * v[2], sum[2] + u[0] * v[1] - u[1] * v[0]];
  }
  return size(sum) / 2 > 1e-3;
}

/** What's left of a face outside a wing, in pieces. */
function outside(points: Solid[], wing: Wing): Solid[][] {
  const line = points.length === 2;
  const pieces: Solid[][] = [];
  let rest = points;
  const limits = [
    ...wing.foot.map((_, i) => {
      const { n, d } = outward(wing.foot, i);
      return ([x, y]: Solid) => n[0] * x + n[1] * y - d;
    }),
    ...wing.roof.map(([a, b, c]) => ([x, y, z]: Solid) => z - a * x - b * y - c),
  ];
  for (const over of limits) {
    // On the wing's surface is outside it.
    if (rest.every((p) => over(p) >= -1e-3)) return [points];
    const [under, above] = split(rest, over);
    if (isThere(above, line)) pieces.push(above);
    if (!isThere(under, line)) return [points];
    rest = under;
  }
  return pieces;
}

/** The ground that a wing's roof is over. */
function eavesOf(wing: Wing): Point[] {
  const over = Math.min(0.35, Math.sqrt(Math.abs(wing.foot.reduce((sum, [x, y], i) => sum + x * wing.foot[(i + 1) % wing.foot.length]![1] - wing.foot[(i + 1) % wing.foot.length]![0] * y, 0) / 2)) * 0.08);
  const lines = wing.foot.map((_, i) => {
    const { n, d } = outward(wing.foot, i);
    return { n, d: d + (wing.joined[i] ? 0 : over) };
  });
  return lines.map(({ n, d }, i) => {
    const before = lines[(i + lines.length - 1) % lines.length]!;
    const cross = before.n[0] * n[1] - before.n[1] * n[0];
    if (Math.abs(cross) < 1e-3) return wing.foot[i]!;
    return [(before.d * n[1] - d * before.n[1]) / cross, (before.n[0] * d - n[0] * before.d) / cross];
  });
}

const heightOn = ([a, b, c]: Plane, [x, y]: Point): number => a * x + b * y + c;

/** The roof over a wing: a face for each plane, where that's the lowest. */
function roofOf(wing: Wing): { faces: Solid[][]; edges: Solid[][] }[] {
  const eaves = eavesOf(wing);
  return wing.roof.flatMap((plane, k) => {
    let face = eaves.map((p): Solid => [...p, heightOn(plane, p)]);
    for (const [j, other] of wing.roof.entries()) {
      if (j === k) continue;
      face = split(face, ([x, y, z]) => z - heightOn(other, [x, y]))[0];
    }
    if (face.length < 3 || !isThere(face, false)) return [];
    // The ends of a roof with a gable, which have boards: they aren't level, and they're at the edge.
    const edges = face.flatMap((p, i): Solid[][] => {
      const q = face[(i + 1) % face.length]!;
      if (Math.abs(p[2] - q[2]) < 0.05) return [];
      return wing.foot.some((_, side) => {
        const { n } = outward(wing.foot, side);
        const edge = n[0] * eaves[side]![0] + n[1] * eaves[side]![1];
        return !wing.joined[side] && [p, q].every((c) => Math.abs(n[0] * c[0] + n[1] * c[1] - edge) < 1e-3);
      }) ? [[p, q]] : [];
    });
    const { into } = wing;
    if (!into) return [{ faces: [face], edges }];
    const [own, over] = split(face, ([x, y]) => into.n[0] * x + into.n[1] * y - into.d);
    let inside = over;
    for (let i = 0; i < into.foot.length; i++) {
      const { n, d } = outward(into.foot, i);
      inside = split(inside, ([x, y]) => n[0] * x + n[1] * y - d)[0];
    }
    const faces = [own, inside].filter((part) => isThere(part, false));
    return faces.length > 0 ? [{ faces, edges }] : [];
  });
}

/** How high the roof is above a spot in the building, or undefined outside it. */
export function roofAt(house: House, at: Point): number | undefined {
  const over = house.wings.filter((wing) => within(wing.foot, at, -1e-6)).map((wing) => roofOver(wing, at));
  return over.length > 0 ? Math.max(...over) : undefined;
}

function drawBuilding({ shape, house, openings }: Pick<Drawn, "shape" | "house" | "openings">, turns: number, id?: string): Standing {
  const onMap = ([x, y, z]: Solid): Solid => [...quarter(onPlot(shape, [x, y]), turns), z];
  const wall = WALL_COLORS[shape.paint];
  const roof = ROOF_COLORS[shape.roofPaint];
  /** Which way something faces once everything is turned. */
  const facing = (n: Point): Point => {
    const [a, b] = [onMap([0, 0, 0]), onMap([...n, 0])];
    return [b[0] - a[0], b[1] - a[1]];
  };
  const isSeen = (n: Point): boolean => facing(n)[0] + facing(n)[1] > 1e-6;
  const faces: Face[] = [];
  /** Adds what can be seen of a face, without what's inside a wing. */
  const add = (points: Solid[], look: Face["look"]) => {
    let pieces = [points];
    for (const wing of house.wings) pieces = pieces.flatMap((piece) => outside(piece, wing));
    // Faces that meet would have thin lines between them.
    const together = look.fill && !look.stroke ? { stroke: look.fill, width: 0.8 } : {};
    faces.push(...pieces.map((piece) => ({ points: piece, look: { ...look, ...together } })));
  };

  for (const wing of house.wings) {
    for (const [i, p] of wing.foot.entries()) {
      const q = wing.foot[(i + 1) % wing.foot.length]!;
      const { n } = outward(wing.foot, i);
      if (!isSeen(n)) continue;
      let face: Solid[] = [[...p, 0], [...q, 0], [...q, wing.top + 50], [...p, wing.top + 50]];
      for (const plane of wing.roof) face = split(face, ([x, y, z]) => z - heightOn(plane, [x, y]))[0];
      if (isThere(face, false)) add(face, { fill: mix(wall.dark, wall.light, lightOn(facing(n))) });
    }
  }
  for (const wing of house.wings) {
    for (const { faces: parts, edges } of roofOf(wing)) {
      const n = normal(parts[0]!.map(onMap));
      for (const part of parts) add(part, { fill: n[0] + n[1] + n[2] > 1e-6 ? mix(roof.dark, roof.light, lightOn([n[0], n[1]])) : roof.dark });
      for (const edge of edges) {
        const way: Point = [edge[1]![1] - edge[0]![1], edge[0]![0] - edge[1]![0]];
        const middle = spanOf(wing.foot)!;
        const out = Math.sign(way[0] * (edge[0]![0] - (middle.x0 + middle.x1) / 2) + way[1] * (edge[0]![1] - (middle.y0 + middle.y1) / 2));
        if (isSeen([way[0] * out, way[1] * out])) add(edge, { stroke: wall.trim, width: 1.4 });
      }
    }
  }

  const walls = outerWalls(house);
  for (const a of walls) {
    for (const b of walls) {
      // The corners that stick out, which have a post.
      if (Math.hypot(a.to[0] - b.from[0], a.to[1] - b.from[1]) > 0.02 || a.n[0] * b.n[1] - a.n[1] * b.n[0] < 0.3 || !(isSeen(a.n) || isSeen(b.n))) continue;
      const over = house.wings.filter((w) => within(w.foot, a.to, -0.02)).map((w) => roofOver(w, a.to));
      if (over.length > 0) add([[...a.to, 0], [...a.to, Math.max(...over)]], { stroke: wall.trim, width: 1.6 });
    }
  }

  for (const o of openings) {
    const spot = wallFor(house, o);
    if (!spot || !isSeen(spot.n)) continue;
    const half = Math.min(o.width, spot.to - spot.from) / 2;
    const middle = Math.min(spot.to - half, Math.max(spot.from + half, 0));
    const p = (by: number, z: number): Solid => [spot.at[0] + spot.along[0] * (middle + by), spot.at[1] + spot.along[1] * (middle + by), z];
    add([p(-half, o.up), p(half, o.up), p(half, o.up + o.height), p(-half, o.up + o.height)], { fill: o.kind === "window" ? GLASS : o.kind === "gate" ? mix(wall.dark, "#000000", 0.35) : DOOR, stroke: wall.trim, width: 1.4 });
  }

  for (const o of openings) {
    if (o.kind !== "chimney") continue;
    const half = o.width / 2;
    const [wing, [x, y]] = onRoof(house, [o.x, o.y], half);
    const [from, to] = [Math.min(wing.walls, roofOver(wing, [x, y])), wing.top + o.height];
    const ring = (z: number): Solid[] => [[x - half, y - half, z], [x + half, y - half, z], [x + half, y + half, z], [x - half, y + half, z]];
    const [low, high] = [ring(from), ring(to)];
    for (const [i, n] of ([[0, -1], [1, 0], [0, 1], [-1, 0]] as Point[]).entries()) {
      if (isSeen(n)) add([low[i]!, low[(i + 1) % 4]!, high[(i + 1) % 4]!, high[i]!], { fill: mix("#70757a", "#8d9297", lightOn(facing(n))) });
    }
    add(high, { fill: "#a9adb1" });
  }

  const highest = house.wings.reduce((a, b) => (b.top > a.top + 1e-6 ? b : a));
  const box = spanOf(highest.foot)!;
  const middle: Point = [(box.x0 + box.x1) / 2, shape.roof === "lean-to" ? box.y0 : (box.y0 + box.y1) / 2];
  return {
    ...(id !== undefined && { id }),
    strokes: nearestLast(faces.map((face) => ({ ...face, points: face.points.map(onMap) }))).map(({ points, look }) => ({ points: points.map(project), ...look })),
    top: project(onMap([...middle, highest.top])),
  };
}

/** The wing that a chimney is on, and where it has room there. */
function onRoof({ wings }: House, at: Point, half: number): [Wing, Point] {
  const places = wings.map((wing): [Wing, Point] => {
    const box = spanOf(wing.foot)!;
    return [wing, [Math.min(box.x1 - half, Math.max(box.x0 + half, at[0])), Math.min(box.y1 - half, Math.max(box.y0 + half, at[1]))]];
  });
  const off = ([, p]: [Wing, Point]) => Math.hypot(p[0] - at[0], p[1] - at[1]);
  return places.toSorted((a, b) => off(a) - off(b) || b[0].top - a[0].top)[0]!;
}

/** How near a flat face is where it's seen at a spot in the drawing, along the way that someone looks. */
function nearness(points: readonly Solid[], at: Point): number {
  const [a, b] = points as [Solid, Solid];
  if (points.length === 2) {
    const [p, q] = [project(a), project(b)];
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const t = ((at[0] - p[0]) * dx + (at[1] - p[1]) * dy) / (dx * dx + dy * dy || 1);
    return a[0] + a[1] + a[2] + t * (b[0] + b[1] + b[2] - a[0] - a[1] - a[2]);
  }
  const n = normal(points);
  // The spot on the ground that's seen there, and from that towards the viewer until the face.
  const [x, y] = [at[1] + at[0] / (2 * ACROSS), at[1] - at[0] / (2 * ACROSS)];
  return (3 * (n[0] * (a[0] - x) + n[1] * (a[1] - y) + n[2] * a[2])) / (n[0] + n[1] + n[2]) + x + y;
}

/** A spot in the drawing that two faces both cover, or undefined if there's none. */
function commonSpot(a: readonly Point[], b: readonly Point[]): Point | undefined {
  const [clip, other] = a.length > 2 ? [a, b] : [b, a];
  if (clip.length < 3) return undefined;
  const sign = Math.sign(clip.reduce((sum, [x, y], i) => sum + x * clip[(i + 1) % clip.length]![1] - clip[(i + 1) % clip.length]![0] * y, 0));
  let rest: Solid[] = other.map((p): Solid => [...p, 0]);
  for (let i = 0; i < clip.length && rest.length > 0; i++) {
    const { n, d } = outward(clip, i);
    rest = split(rest, ([x, y]) => (n[0] * x + n[1] * y - d) * sign)[0];
  }
  if (!isThere(rest, other.length === 2)) return undefined;
  return [rest.reduce((sum, p) => sum + p[0], 0) / rest.length, rest.reduce((sum, p) => sum + p[1], 0) / rest.length];
}

/** The order in which faces cover each other. What's on another, such as a window on its wall, comes after it. */
function nearestLast(faces: readonly Face[]): Face[] {
  // Seen from the side, a face is only a line.
  const all = faces.map((face) => ({ face, flat: face.points.map(project) })).filter(({ face, flat }) => face.points.length === 2 || isThere(flat.map((p): Solid => [...p, 0]), false));
  const boxes = all.map(({ flat }) => spanOf(flat)!);
  return inOrder(all.length, (i, j) => {
    if (!touches(boxes[i]!, boxes[j]!)) return 0;
    const at = commonSpot(all[i]!.flat, all[j]!.flat);
    if (!at) return 0;
    const by = nearness(all[i]!.face.points, at) - nearness(all[j]!.face.points, at);
    return Math.abs(by) < 1e-3 ? i - j : by;
  }).map((i) => all[i]!.face);
}

const circle = ([x, y]: Point, rx: number, ry = rx): Point[] => Array.from({ length: 14 }, (_, i) => [x + rx * Math.cos((i * Math.PI) / 7), y + ry * Math.sin((i * Math.PI) / 7)]);

function drawPlant(kind: "spruce" | "tree" | "bush", point: Point, size: number): Standing {
  const [x, y] = project([...point, 0]);
  const trunk = (to: number): Stroke => ({ points: [[x - size * 0.03, y], [x + size * 0.03, y], [x + size * 0.03, y - to], [x - size * 0.03, y - to]], fill: "#6b5240" });
  const layer = (from: number, to: number, half: number, fill: string): Stroke => ({ points: [[x - half * size, y - from * size], [x + half * size, y - from * size], [x, y - to * size]], fill });
  const strokes =
    kind === "spruce"
      ? [trunk(size * 0.14), layer(0.1, 0.62, 0.2, "#2f5d44"), layer(0.36, 0.84, 0.16, "#356a4d"), layer(0.62, 1, 0.11, "#3c7757")]
      : kind === "tree"
        ? [trunk(size * 0.4), { points: circle([x, y - size * 0.62], size * 0.33, size * 0.37), fill: "#54804c" }, { points: circle([x - size * 0.08, y - size * 0.7], size * 0.2, size * 0.22), fill: "#68955d" }]
        : [{ points: circle([x, y - size * 0.4], size * 0.55, size * 0.45), fill: "#4b7748" }, { points: circle([x - size * 0.15, y - size * 0.5], size * 0.3, size * 0.25), fill: "#5d8b57" }];
  return { strokes, top: [x, y - size] };
}

/** One stretch of a hedge or a fence. */
function drawBarrier(kind: "hedge" | "fence", a: Point, b: Point, size: number): Standing {
  if (kind === "fence") {
    const posts = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    const at = (share: number, z: number): Point => project([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, z]);
    const line = (points: Point[]): Stroke => ({ points, stroke: "#9b8d79", width: 1.3 });
    return { strokes: [line([at(0, 0.85), at(1, 0.85)]), line([at(0, 0.45), at(1, 0.45)]), ...Array.from({ length: posts + 1 }, (_, i) => line([at(i / posts, 0), at(i / posts, 1)]))], top: at(0.5, 1) };
  }
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, ny] = [((b[1] - a[1]) / length) * (size / 2), ((a[0] - b[0]) / length) * (size / 2)];
  const ring: Point[] = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
  const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const sides = ring.flatMap((p, i): Stroke[] => {
    const q = ring[(i + 1) % 4]!;
    const out: Point = [(p[0] + q[0]) / 2 - middle[0], (p[1] + q[1]) / 2 - middle[1]];
    return out[0] + out[1] > 1e-6 ? [{ points: [[...p, 0], [...q, 0], [...q, 1.3], [...p, 1.3]].map((s) => project(s as unknown as Solid)), fill: mix("#3f6a40", "#4b7748", lightOn(out)) }] : [];
  });
  return { strokes: [...sides, { points: ring.map((p) => project([...p, 1.3])), fill: "#5d8b57" }], top: project([...middle, 1.3]) };
}

/** Rounds the corners of an area that has none in nature. */
function rounded(points: readonly Point[]): Point[] {
  const n = points.length;
  return points.flatMap((p1, i) => {
    const [p0, p2, p3] = [points[(i + n - 1) % n]!, points[(i + 1) % n]!, points[(i + 2) % n]!];
    return [0, 0.25, 0.5, 0.75].map((t): Point => {
      const at = (k: 0 | 1) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3);
      return [at(0), at(1)];
    });
  });
}

/** An area's outline as it's drawn. */
export const edgeOf = (ground: GroundShape): Point[] => (ground.kind === "water" || ground.kind === "forest" ? rounded(ground.points) : ground.points);

/** What's under what: a path goes over the grass. */
const LAYERS = ["grass", "forest", "field", "water", "gravel", "paving", "path", "deck"];
/** What lies on the ground, the lowest first. */
export const lying = (ground: readonly GroundShape[]): GroundShape[] => ground.filter((g) => LAYERS.includes(g.kind)).toSorted((a, b) => LAYERS.indexOf(a.kind) - LAYERS.indexOf(b.kind));

interface Placed extends Standing {
  /** The corners of where it stands. A house with wings has several of them. */
  feet: Point[][];
  box: Box;
}

/**
 * Whether a hides part of b, or b of a, for two things that stand beside each
 * other: a line between them says who's nearer. 1 if a is nearer, -1 if b is.
 */
function nearerFoot(a: Point[], b: Point[]): number {
  const depth = (foot: Point[]) => foot.reduce((sum, [x, y]) => sum + x + y, 0) / foot.length;
  const guess = Math.sign(depth(a) - depth(b)) || 1;
  let other = false;
  for (const foot of [a, b]) {
    for (const [i, p] of foot.entries()) {
      const q = foot[(i + 1) % foot.length]!;
      const n: Point = [q[1] - p[1], p[0] - q[0]];
      const on = (points: Point[]) => points.map((r) => r[0] * n[0] + r[1] * n[1]);
      const [as, bs] = [on(a), on(b)];
      const towards = Math.sign(n[0] + n[1]);
      const side = Math.min(...as) >= Math.max(...bs) - 1e-9 ? towards : Math.min(...bs) >= Math.max(...as) - 1e-9 ? -towards : 0;
      if (side === guess) return guess;
      if (side !== 0) other = true;
    }
  }
  return other ? -guess : guess;
}

/** The same for what has wings. Those that are in line with the other, seen from the viewer, decide. */
function nearer(a: Placed, b: Placed): number {
  if (a.feet.length === 1 && b.feet.length === 1) return nearerFoot(a.feet[0]!, b.feet[0]!);
  const acrossOf = (foot: Point[]) => foot.map(([x, y]) => x - y);
  let [sum, rest] = [0, 0];
  for (const p of a.feet) {
    for (const q of b.feet) {
      const [u, v] = [acrossOf(p), acrossOf(q)];
      const common = Math.min(Math.max(...u), Math.max(...v)) - Math.max(Math.min(...u), Math.min(...v));
      const side = nearerFoot(p, q);
      if (common > 0) sum += side * common;
      else rest += side;
    }
  }
  return sum || rest || 1;
}

const touches = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Numbers up to count, so that one that's before another comes first. before is above 0 if the first is nearer, and 0 if it doesn't matter. */
function inOrder(count: number, before: (a: number, b: number) => number): number[] {
  const over: number[][] = Array.from({ length: count }, () => []);
  const waits = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < i; j++) {
      const by = before(i, j);
      if (by === 0) continue;
      over[by > 0 ? j : i]!.push(by > 0 ? i : j);
      waits[by > 0 ? i : j]!++;
    }
  }
  const order: number[] = [];
  const left = new Set(waits.keys());
  while (left.size > 0) {
    // Three things can each be behind the next. Then one of them has to go first.
    let next: number | undefined;
    for (const i of left) if (next === undefined || waits[i]! < waits[next]!) if (waits[(next = i)] === 0) break;
    left.delete(next!);
    order.push(next!);
    for (const i of over[next!]!) waits[i]!--;
  }
  return order;
}

/** The farthest first, so that what's nearer is drawn over it. */
const farthestFirst = (all: Placed[]): Placed[] => inOrder(all.length, (i, j) => (touches(all[i]!.box, all[j]!.box) ? nearer(all[i]!, all[j]!) : 0)).map((i) => all[i]!);

/** The smallest box around what's drawn. */
const spanOfStrokes = (strokes: readonly Stroke[]): Box => spanOf(strokes.flatMap((s) => s.points))!;

/** How far around the buildings the drawing goes, in metres. What's on the ground can go on beyond it. */
const AROUND = 5;

/** The whole map, seen from a corner. spots are things outdoors, which have to be in view too. */
export function drawMap(plot: Plot, { turns = 0, spots = [] }: { turns?: number; spots?: readonly Point[] } = {}): Scene {
  const at = (point: Point, up = 0): Point => project([...quarter(point, turns), up]);
  const turned = (points: readonly Point[]): Point[] => points.map((p) => quarter(p, turns));
  const placed = (standing: Standing, ...feet: Point[][]): Placed => ({ ...standing, feet, box: spanOfStrokes(standing.strokes) });

  const buildings = plot.buildings.map((b) => placed(drawBuilding(b, turns, b.place.id), ...b.house.wings.map((wing) => turned(wing.foot.map((p) => onPlot(b.shape, p))))));
  const plants = plot.ground.flatMap((g) => {
    const points = turned(g.points);
    if (g.kind === "spruce" || g.kind === "tree" || g.kind === "bush") {
      const kind = g.kind;
      return points.map((p) => placed(drawPlant(kind, p, g.size), [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]].map(([x, y]): Point => [p[0] + x!, p[1] + y!])));
    }
    if (g.kind === "hedge" || g.kind === "fence") {
      const kind = g.kind;
      return points.slice(1).map((p, i) => placed(drawBarrier(kind, points[i]!, p, g.size), [points[i]!, p]));
    }
    return [];
  });

  const core = spanOf([...plot.buildings.flatMap((b) => corners(b.shape)), ...spots]);
  const near = core && grown(core, AROUND);
  const inside = (p: Point): boolean => !near || (p[0] >= near.x0 && p[0] <= near.x1 && p[1] >= near.y0 && p[1] <= near.y1);
  const clamp = (p: Point): Point => (near ? [Math.min(near.x1, Math.max(near.x0, p[0])), Math.min(near.y1, Math.max(near.y0, p[1]))] : p);
  const frame = spanOf([
    ...buildings.flatMap((b) => [[b.box.x0, b.box.y0], [b.box.x1, b.box.y1]] as Point[]),
    ...spots.map((p) => at(p)),
    ...plot.ground.flatMap((g) => (GROUNDS[g.kind].as === "area" ? edgeOf(g).map(clamp) : g.points.filter(inside)).map((p) => at(p))),
    ...(near ? [] : plants.flatMap((p) => [[p.box.x0, p.box.y0], [p.box.x1, p.box.y1]] as Point[])),
  ]);

  return {
    at,
    ground: lying(plot.ground).map((g) => ({ points: edgeOf(g).map((p) => at(p)), ground: g.kind, of: g, ...(g.kind === "path" && { span: g.size }) })),
    standing: farthestFirst([...plants, ...buildings]),
    frame: grown(frame ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, 1.2),
  };
}

/** One building by itself, as on the screen where it gets its shape. */
export function drawAlone(building: Pick<Drawn, "shape" | "house" | "openings">, turns = 0): Scene {
  const drawn = drawBuilding(building, turns);
  return { at: (p, up = 0) => project([...quarter(p, turns), up]), ground: [], standing: [drawn], frame: grown(spanOfStrokes(drawn.strokes), 1) };
}
