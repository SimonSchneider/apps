// Draws the map as a model seen from above at an angle, from the shapes in
// shapes.ts. It only works out what goes where, in metres. ui/map.tsx puts it
// on the screen.
//
// Someone looks at the plot from the southeast corner, or from another one
// after turning it. A step to the east goes down to the right, a step to the
// south goes down to the left, and a step up goes up.
import { corners, GROUNDS, grown, onPlot, spanOf, type Box, type GroundShape, type OpeningShape, type Paint, type Plot, type Point, type RoofPaint, type Shape, type Wall } from "./shapes.ts";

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

const WALL: Record<Wall, Point> = { front: [0, 1], back: [0, -1], left: [-1, 0], right: [1, 0] };

/** The roof's faces, as if the building's back left corner was at 0, 0. */
function roofFaces({ length: l, width: w, walls: h, roof, roofHeight: r }: Shape): Solid[][] {
  const o = Math.min(0.35, w * 0.08);
  const top = h + r;
  if (roof === "flat") return [[[-o, -o, h], [l + o, -o, h], [l + o, w + o, h], [-o, w + o, h]]];
  if (roof === "lean-to") {
    const drop = (o * r) / w;
    return [[[-o, -o, top + drop], [l + o, -o, top + drop], [l + o, w + o, h - drop], [-o, w + o, h - drop]]];
  }
  if (roof === "hip") {
    const in_ = Math.min(l, w) / 2;
    const e = h - (o * r) / in_;
    const [a, b]: Solid[] = l >= w ? [[in_, w / 2, top], [l - in_, w / 2, top]] : [[l / 2, in_, top], [l / 2, w - in_, top]];
    const [nw, ne, se, sw]: Solid[] = [[-o, -o, e], [l + o, -o, e], [l + o, w + o, e], [-o, w + o, e]];
    return l >= w ? [[nw!, ne!, b!, a!], [sw!, se!, b!, a!], [nw!, sw!, a!], [ne!, se!, b!]] : [[nw!, sw!, b!, a!], [ne!, se!, b!, a!], [nw!, ne!, a!], [sw!, se!, b!]];
  }
  const e = h - (o * r) / (w / 2);
  return [
    [[-o, -o, e], [l + o, -o, e], [l + o, w / 2, top], [-o, w / 2, top]],
    [[-o, w + o, e], [l + o, w + o, e], [l + o, w / 2, top], [-o, w / 2, top]],
  ];
}

/** How high the roof is above a spot in the building. */
export function roofAt({ length: l, width: w, walls: h, roof, roofHeight: r }: Shape, [x, y]: Point): number {
  if (roof === "flat") return h;
  if (roof === "lean-to") return h + r * (1 - y / w);
  const toSide = Math.min(y, w - y);
  return h + (roof === "hip" ? (r * Math.min(toSide, x, l - x)) / (Math.min(l, w) / 2) : (r * toSide) / (w / 2));
}

/** A wall's outline, with what the roof leaves open above it. */
function wallFace({ length: l, width: w, walls: h, roof, roofHeight: r }: Shape, wall: Wall): Solid[] {
  const high = roof === "lean-to" ? h + r : h;
  if (wall === "front") return [[0, w, 0], [l, w, 0], [l, w, h], [0, w, h]];
  if (wall === "back") return [[0, 0, 0], [l, 0, 0], [l, 0, high], [0, 0, high]];
  const x = wall === "left" ? 0 : l;
  return [[x, 0, 0], [x, w, 0], [x, w, h], ...(roof === "gable" ? [[x, w / 2, h + r] as Solid] : []), [x, 0, high]];
}

function drawBuilding(shape: Shape, openings: readonly OpeningShape[], turns: number, id?: string): Standing {
  const { length: l, width: w } = shape;
  const onMap = ([x, y, z]: Solid): Solid => [...quarter(onPlot(shape, [x, y]), turns), z];
  const wall = WALL_COLORS[shape.paint];
  const roof = ROOF_COLORS[shape.roofPaint];
  const flat = (face: readonly Solid[]): Point[] => face.map((p) => project(onMap(p)));

  // Which way a wall faces once everything is turned.
  const facing = (name: Wall): Point => {
    const [a, b] = [onMap([0, 0, 0]), onMap([...WALL[name], 0])];
    return [b[0] - a[0], b[1] - a[1]];
  };
  const seen = (Object.keys(WALL) as Wall[]).filter((name) => facing(name)[0] + facing(name)[1] > 1e-6);

  const faces = roofFaces(shape).map((face) => {
    const n = normal(face.map(onMap));
    return { face, seen: n[0] + n[1] + n[2] > 1e-6, light: lightOn([n[0], n[1]]) };
  });
  const roofStroke = ({ face, light, seen }: (typeof faces)[number]): Stroke => ({ points: flat(face), fill: seen ? mix(roof.dark, roof.light, light) : roof.dark });

  const chimneys = openings
    .filter((o) => o.kind === "chimney")
    .map((o) => {
      const half = o.width / 2;
      const [x, y] = [Math.min(l - half, Math.max(half, o.x)), Math.min(w - half, Math.max(half, o.y))];
      // It's behind the ridge if its side of the roof can't be seen.
      const onSeen = shape.roof === "gable" ? faces[y < w / 2 ? 0 : 1]!.seen : true;
      const from = Math.min(...[[x - half, y - half], [x + half, y + half]].map((p) => roofAt(shape, p as unknown as Point)));
      const to = Math.max(shape.walls + (shape.roof === "flat" ? 0 : shape.roofHeight), from) + o.height;
      const ring = (z: number): Solid[] => [[x - half, y - half, z], [x + half, y - half, z], [x + half, y + half, z], [x - half, y + half, z]];
      const [low, high] = [ring(from), ring(to)];
      const sides: Wall[] = ["back", "right", "front", "left"];
      const strokes: Stroke[] = sides.flatMap((side, i) => (seen.includes(side) ? [{ points: flat([low[i]!, low[(i + 1) % 4]!, high[(i + 1) % 4]!, high[i]!]), fill: mix("#70757a", "#8d9297", lightOn(facing(side))) }] : []));
      return { onSeen, strokes: [...strokes, { points: flat(high), fill: "#a9adb1" }] };
    });

  const inWall = (o: OpeningShape): Stroke => {
    const half = o.width / 2;
    const along = o.wall === "front" || o.wall === "back";
    const at = Math.min((along ? l : w) - half, Math.max(half, along ? o.x : o.y));
    const fixed = o.wall === "front" ? w : o.wall === "right" ? l : 0;
    const p = (by: number, z: number): Solid => (along ? [at + by, fixed, z] : [fixed, at + by, z]);
    const gate = mix(wall.dark, "#000000", 0.35);
    return { points: flat([p(-half, o.up), p(half, o.up), p(half, o.up + o.height), p(-half, o.up + o.height)]), fill: o.kind === "window" ? GLASS : o.kind === "gate" ? gate : DOOR, stroke: wall.trim, width: 1.4 };
  };

  const walls = seen.flatMap((name): Stroke[] => [
    { points: flat(wallFace(shape, name)), fill: mix(wall.dark, wall.light, lightOn(facing(name))) },
    ...openings.filter((o) => o.wall === name).map(inWall),
  ]);
  const posts = ([["back", "left", 0, 0], ["back", "right", l, 0], ["front", "right", l, w], ["front", "left", 0, w]] as const)
    .filter(([a, b]) => seen.includes(a) || seen.includes(b))
    .map(([, , x, y]): Stroke => ({ points: flat([[x, y, 0], [x, y, shape.walls]]), stroke: wall.trim, width: 1.6 }));
  // The boards along the edge of the roof, at a gable that can be seen.
  const boards = shape.roof === "gable" ? (["left", "right"] as const).filter((name) => seen.includes(name)).map((name): Stroke => {
    const [back, front] = [faces[0]!.face, faces[1]!.face];
    const i = name === "left" ? 0 : 1;
    return { points: flat([back[i]!, back[3 - i]!, front[i]!]), stroke: wall.trim, width: 1.4 };
  }) : [];

  const ridge = shape.roof === "flat" ? shape.walls : shape.walls + shape.roofHeight;
  return {
    ...(id !== undefined && { id }),
    strokes: [
      ...faces.filter((f) => !f.seen).map(roofStroke),
      ...chimneys.filter((c) => !c.onSeen).flatMap((c) => c.strokes),
      ...walls,
      ...posts,
      ...faces.filter((f) => f.seen).map(roofStroke),
      ...boards,
      ...chimneys.filter((c) => c.onSeen).flatMap((c) => c.strokes),
    ],
    top: project(onMap([l / 2, shape.roof === "lean-to" ? 0 : w / 2, ridge])),
  };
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
  /** The corners of where it stands. */
  foot: Point[];
  box: Box;
}

/**
 * Whether a hides part of b, or b of a, for two things that stand beside each
 * other: a line between them says who's nearer. 1 if a is nearer, -1 if b is.
 */
function nearer(a: Placed, b: Placed): number {
  const depth = (p: Placed) => p.foot.reduce((sum, [x, y]) => sum + x + y, 0) / p.foot.length;
  const guess = Math.sign(depth(a) - depth(b)) || 1;
  let other = false;
  for (const foot of [a.foot, b.foot]) {
    for (const [i, p] of foot.entries()) {
      const q = foot[(i + 1) % foot.length]!;
      const n: Point = [q[1] - p[1], p[0] - q[0]];
      const on = (points: Point[]) => points.map((r) => r[0] * n[0] + r[1] * n[1]);
      const [as, bs] = [on(a.foot), on(b.foot)];
      const towards = Math.sign(n[0] + n[1]);
      const side = Math.min(...as) >= Math.max(...bs) - 1e-9 ? towards : Math.min(...bs) >= Math.max(...as) - 1e-9 ? -towards : 0;
      if (side === guess) return guess;
      if (side !== 0) other = true;
    }
  }
  return other ? -guess : guess;
}

/** The farthest first, so that what's nearer is drawn over it. */
function farthestFirst(all: Placed[]): Placed[] {
  const behind = all.map(() => new Set<number>());
  const touches = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < i; j++) {
      if (!touches(all[i]!.box, all[j]!.box)) continue;
      if (nearer(all[i]!, all[j]!) > 0) behind[i]!.add(j);
      else behind[j]!.add(i);
    }
  }
  const order: Placed[] = [];
  const left = new Set(all.keys());
  while (left.size > 0) {
    // Three things can each be behind the next. Then one of them has to go first.
    const next = [...left].find((i) => [...behind[i]!].every((j) => !left.has(j))) ?? [...left][0]!;
    left.delete(next);
    order.push(all[next]!);
  }
  return order;
}

/** The smallest box around what's drawn. */
const spanOfStrokes = (strokes: readonly Stroke[]): Box => spanOf(strokes.flatMap((s) => s.points))!;

/** How far around the buildings the drawing goes, in metres. What's on the ground can go on beyond it. */
const AROUND = 7;

/** The whole map, seen from a corner. spots are things outdoors, which have to be in view too. */
export function drawMap(plot: Plot, { turns = 0, spots = [] }: { turns?: number; spots?: readonly Point[] } = {}): Scene {
  const at = (point: Point, up = 0): Point => project([...quarter(point, turns), up]);
  const turned = (points: readonly Point[]): Point[] => points.map((p) => quarter(p, turns));
  const placed = (standing: Standing, foot: Point[]): Placed => ({ ...standing, foot, box: spanOfStrokes(standing.strokes) });

  const buildings = plot.buildings.map((b) => placed(drawBuilding(b.shape, b.openings, turns, b.place.id), turned(corners(b.shape))));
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
export function drawAlone(shape: Shape, openings: readonly OpeningShape[], turns = 0): Scene {
  const building = drawBuilding(shape, openings, turns);
  return { at: (p, up = 0) => project([...quarter(p, turns), up]), ground: [], standing: [building], frame: grown(spanOfStrokes(building.strokes), 1) };
}
