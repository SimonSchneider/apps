// The shapes that the map is drawn from, as people or an assistant put them
// in. Everything is in metres. What's missing or makes no sense gets what's
// usual, so that half a shape can be drawn too.
import type { Row, Store } from "platform/sync/store.ts";
import type { Place } from "./places.ts";

export type Point = readonly [x: number, y: number];
export type Opening = Row<"opening">;
export type Ground = Row<"ground">;

export const ROOFS = ["gable", "hip", "lean-to", "flat"] as const;
export type Roof = (typeof ROOFS)[number];

export const WALLS = ["front", "back", "left", "right"] as const;
export type Wall = (typeof WALLS)[number];

export const PAINTS = ["red", "yellow", "white", "grey", "wood", "green", "blue", "black"] as const;
export type Paint = (typeof PAINTS)[number];

export const ROOF_PAINTS = ["grey", "black", "tiles", "green", "light"] as const;
export type RoofPaint = (typeof ROOF_PAINTS)[number];

export const OPENINGS = ["door", "window", "gate", "chimney"] as const;
/** What's between the rooms. */
export const INDOORS = ["door", "doorway", "stairs"] as const;
export type OpeningKind = (typeof OPENINGS)[number] | (typeof INDOORS)[number];

/** What's usual for each kind. */
export const USUAL_OPENING: Record<OpeningKind, { width: number; height: number; up: number }> = {
  door: { width: 0.9, height: 2, up: 0 },
  window: { width: 1.2, height: 1.1, up: 0.9 },
  gate: { width: 2.6, height: 2.4, up: 0 },
  chimney: { width: 0.7, height: 0.6, up: 0 },
  doorway: { width: 1.2, height: 2, up: 0 },
  stairs: { width: 0.9, height: 2.5, up: 0 },
};

/** What can be on the ground. An area has corners, a line has bends, and the others stand at each of their points. */
export const GROUNDS = {
  grass: { as: "area" },
  field: { as: "area" },
  forest: { as: "area" },
  gravel: { as: "area" },
  paving: { as: "area" },
  deck: { as: "area" },
  water: { as: "area" },
  path: { as: "line", size: 1.5 },
  fence: { as: "line", size: 0.2 },
  hedge: { as: "line", size: 0.8 },
  spruce: { as: "point", size: 6 },
  tree: { as: "point", size: 5 },
  bush: { as: "point", size: 1.2 },
} as const satisfies Record<string, { as: "area" | "line" | "point"; size?: number }>;
export type GroundKind = keyof typeof GROUNDS;
export const GROUND_KINDS = Object.keys(GROUNDS) as GroundKind[];

/** How many points make one. */
export const fewest = (kind: GroundKind): number => ({ area: 3, line: 2, point: 1 })[GROUNDS[kind].as];

const oneOf = <T extends string>(all: readonly T[], value: string): T => (all.includes(value as T) ? (value as T) : all[0]!);
const between = (value: number | null, least: number, most: number, usual: number): number => (value === null || !Number.isFinite(value) ? usual : Math.min(most, Math.max(least, value)));

/** The least and the most that each measure may be. */
export const LIMITS = {
  position: [-5000, 5000],
  length: [0.5, 200],
  width: [0.5, 200],
  walls: [0.3, 50],
  roofHeight: [0, 30],
  turned: [-360, 360],
  opening: [0.1, 50],
  size: [0.1, 50],
} as const satisfies Record<string, readonly [number, number]>;

/** A building as it's drawn. */
export interface Shape {
  x: number;
  y: number;
  length: number;
  width: number;
  walls: number;
  roof: Roof;
  roofHeight: number;
  turned: number;
  paint: Paint;
  roofPaint: RoofPaint;
}

/** The fields of a place that are its shape. */
export const SHAPE_FIELDS = ["x", "y", "length", "width", "walls", "roof", "roofHeight", "turned", "paint", "roofPaint"] as const;

/** A building's shape, or undefined if it isn't on the map yet. */
export function shapeOf(place: Pick<Place, (typeof SHAPE_FIELDS)[number]>): Shape | undefined {
  const { x, y } = place;
  if (x === null || y === null || !place.length || !place.width) return undefined;
  const width = between(place.width, ...LIMITS.width, 5);
  return {
    x: between(x, ...LIMITS.position, 0),
    y: between(y, ...LIMITS.position, 0),
    length: between(place.length, ...LIMITS.length, 8),
    width,
    walls: between(place.walls, ...LIMITS.walls, 2.7),
    roof: oneOf(ROOFS, place.roof),
    roofHeight: between(place.roofHeight, ...LIMITS.roofHeight, Math.round(width * 4) / 10),
    turned: between(place.turned, ...LIMITS.turned, 0),
    paint: oneOf(PAINTS, place.paint),
    roofPaint: oneOf(ROOF_PAINTS, place.roofPaint),
  };
}

/** Turns a point around another one, clockwise as seen from above. */
export function turn([x, y]: Point, degrees: number, [cx, cy]: Point = [0, 0]): Point {
  const a = (degrees * Math.PI) / 180;
  return [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
}

/** Where a spot in a building, from its back left corner, is on the plot. */
export const onPlot = (shape: Shape, [x, y]: Point): Point => turn([shape.x + x - shape.length / 2, shape.y + y - shape.width / 2], shape.turned, [shape.x, shape.y]);

/** The building's corners on the plot. */
export const corners = (shape: Shape): Point[] =>
  ([[0, 0], [shape.length, 0], [shape.length, shape.width], [0, shape.width]] as Point[]).map((p) => onPlot(shape, p));

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What points span, or undefined for none. */
export function spanOf(points: readonly Point[]): Box | undefined {
  if (points.length === 0) return undefined;
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export const grown = (box: Box, by: number): Box => ({ x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by });

/** To the centimetre, which is as exact as anyone measures. */
export const round = (n: number): number => Math.round(n * 100) / 100 || 0;

/** Points as they're kept: "0,0 4.5,0 4.5,3". What isn't one is left out. */
export function readPoints(text: string): Point[] {
  return text.split(/\s+/).flatMap((pair): Point[] => {
    const parts = pair.split(",");
    const [x, y] = parts.map(Number);
    return parts.length === 2 && parts.every((part) => part !== "") && Number.isFinite(x) && Number.isFinite(y) ? [[x!, y!]] : [];
  });
}

export const writePoints = (points: readonly Point[]): string => points.map(([x, y]) => `${round(x)},${round(y)}`).join(" ");

export interface GroundShape {
  id: string;
  kind: GroundKind;
  points: Point[];
  size: number;
  name: string;
  /** The place that it is, which may not be there. */
  place: string | null;
}

/** Something on the ground as it's drawn, or undefined if it's of a kind that this version doesn't know, or has too few points. */
export function groundOf(ground: Ground): GroundShape | undefined {
  if (!Object.hasOwn(GROUNDS, ground.kind)) return undefined;
  const kind = ground.kind as GroundKind;
  const points = readPoints(ground.points);
  const usual = GROUNDS[kind];
  return points.length < fewest(kind) ? undefined : { id: ground.id, kind, points, size: between(ground.size, ...LIMITS.size, "size" in usual ? usual.size : 1), name: ground.name, place: ground.place };
}

export interface OpeningShape {
  id: string;
  kind: OpeningKind;
  wall: Wall | "";
  x: number;
  y: number;
  width: number;
  height: number;
  up: number;
  floor: number;
  turned: number;
  length: number;
}

/** Floors have whole numbers. */
export const floorOf = (floor: number | null): number => Math.round(between(floor, -5, 50, 0));

/** A door, a window or a chimney as it's drawn, kept inside its building. */
export function openingOf(opening: Opening, shape: Pick<Shape, "length" | "width">): OpeningShape | undefined {
  if (!Object.hasOwn(USUAL_OPENING, opening.kind)) return undefined;
  const kind = opening.kind as OpeningKind;
  const usual = USUAL_OPENING[kind];
  const wall = kind === "chimney" || kind === "doorway" || kind === "stairs" ? "" : (WALLS as readonly string[]).includes(opening.wall) ? (opening.wall as Wall) : "";
  return {
    id: opening.id,
    kind,
    wall,
    x: between(opening.x, 0, shape.length, shape.length / 2),
    y: between(opening.y, 0, shape.width, shape.width / 2),
    width: between(opening.width, ...LIMITS.opening, usual.width),
    height: between(opening.height, ...LIMITS.opening, usual.height),
    up: between(opening.up, 0, 50, usual.up),
    floor: floorOf(opening.floor),
    turned: between(opening.turned, ...LIMITS.turned, 0),
    length: between(opening.length, ...LIMITS.opening, 2.5),
  };
}

export interface Drawn {
  place: Place;
  shape: Shape;
  openings: OpeningShape[];
}

/** Everything that's on a property's map. */
export interface Plot {
  buildings: Drawn[];
  ground: GroundShape[];
}

export function plotOf(store: Store, property: string): Plot {
  const openings = store.all("opening", property);
  return {
    buildings: store.all("place", property).flatMap((place) => {
      const shape = shapeOf(place);
      return shape ? [{ place, shape, openings: openings.filter((o) => o.place === place.id).flatMap((o) => openingOf(o, shape) ?? []) }] : [];
    }),
    ground: store.all("ground", property).toSorted((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1)).flatMap((g) => groundOf(g) ?? []),
  };
}

export const isEmpty = (plot: Plot): boolean => plot.buildings.length === 0 && plot.ground.length === 0;

/** The shape that a building starts with, next to those that are there. */
export function newShape(plot: Plot): Shape {
  const box = spanOf(plot.buildings.flatMap((b) => corners(b.shape)));
  const [length, width] = [8, 5];
  return {
    x: box ? round(Math.ceil(box.x1) + 4 + length / 2) : 0,
    y: box ? round((box.y0 + box.y1) / 2) : 0,
    length,
    width,
    walls: 2.7,
    roof: "gable",
    roofHeight: 2,
    turned: 0,
    paint: "red",
    roofPaint: "grey",
  };
}
