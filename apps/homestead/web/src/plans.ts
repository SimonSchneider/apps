// The plans of a building's floors: where its rooms are, the doors and stairs
// between them, and the spots of the things in them. Everything is in metres
// from the building's back left corner.
import type { Store } from "platform/sync/store.ts";
import { houseOf, type House } from "./house.ts";
import { parentOf, withAllInside, type Place, type Thing } from "./places.ts";
import { fewest, floorOf, LIMITS, openingOf, readPoints, round, shapeOf, spanOf, type Box, type OpeningShape, type Point } from "./shapes.ts";

export interface Room {
  place: Place;
  points: Point[];
  floor: number;
}

export interface Spot {
  thing: Thing;
  at: Point;
  floor: number;
}

export interface Floor {
  floor: number;
  rooms: Room[];
  /** With those in the outer walls. */
  openings: OpeningShape[];
  spots: Spot[];
}

export interface Plan {
  building: Place;
  /** What the building measures, if anyone said. */
  size: { length: number; width: number } | undefined;
  /** What the building looks like, if its size is known. */
  house: House | undefined;
  /** From the lowest. There's always one. */
  floors: Floor[];
}

/** The building that a place is in, or is. */
export function buildingOf(places: readonly Place[], place: Place | undefined): Place | undefined {
  for (let at = place; at; at = parentOf(places, at)) if (at.kind === "building") return at;
  return undefined;
}

export function roomOf(place: Place): Room | undefined {
  const points = readPoints(place.outline);
  return place.kind === "building" || points.length < fewest("grass") ? undefined : { place, points, floor: floorOf(place.floor) };
}

/** Where a thing is on the plan of its building, or on the map if it's in none. */
export function spotOf(places: readonly Place[], thing: Thing): (Spot & { building: Place | undefined }) | undefined {
  if (thing.x === null || thing.y === null) return undefined;
  const building = buildingOf(places, places.find((p) => p.id === thing.place));
  if ((building?.id ?? null) !== thing.spotIn) return undefined;
  return { thing, at: [thing.x, thing.y], floor: building ? floorOf(thing.floor) : 0, building };
}

/** What a thing loses when it's moved: its spot was in the old place. */
export const NO_SPOT = { x: null, y: null, floor: null, spotIn: null } as const;

/** What a room loses when it's moved to another building, whose corner is another. */
export function afterMove(places: readonly Place[], place: Place, inside: string | null): Partial<Place> {
  const to = buildingOf(places, places.find((p) => p.id === inside));
  return place.outline && to?.id !== buildingOf(places, place)?.id ? { outline: "" } : {};
}

/** The places in a building that are on its plans and not on another's. */
export const placesInBuilding = (places: readonly Place[], building: Place): Place[] => withAllInside(places, building).filter((p) => p.id !== building.id && buildingOf(places, p)?.id === building.id);

export function planOf(store: Store, building: Place): Plan {
  const places = store.all("place", building.scope);
  const rooms = placesInBuilding(places, building).flatMap((p) => roomOf(p) ?? []);
  const size = building.length && building.width ? { length: Math.min(LIMITS.length[1], building.length), width: Math.min(LIMITS.width[1], building.width) } : undefined;
  const span = spanOf(rooms.flatMap((r) => r.points));
  const within = size ?? { length: Math.max(1, span?.x1 ?? 50), width: Math.max(1, span?.y1 ?? 50) };
  const openings = store.all("opening", building.scope).filter((o) => o.place === building.id).flatMap((o) => openingOf(o, within) ?? []).filter((o) => o.kind !== "chimney");
  const spots = store.all("thing", building.scope).flatMap((thing) => {
    const spot = spotOf(places, thing);
    return spot?.building?.id === building.id ? [spot] : [];
  });
  const numbers = new Set([...rooms, ...spots, ...openings.filter((o) => !o.wall)].map((r) => r.floor));
  if (numbers.size === 0) numbers.add(0);
  const on = <T extends { floor: number }>(all: T[], floor: number) => all.filter((one) => one.floor === floor);
  const house = size && houseOf({ ...shapeOf({ ...building, x: 0, y: 0 })!, ...size }, building.footprint === "box" ? [] : rooms);
  return { building, size, house, floors: [...numbers].sort((a, b) => a - b).map((floor) => ({ floor, rooms: on(rooms, floor), openings: on(openings, floor), spots: on(spots, floor) })) };
}

export const floorIn = (plan: Plan, floor: number): Floor => plan.floors.find((f) => f.floor === floor) ?? { floor, rooms: [], openings: [], spots: [] };

/** Whether anything is drawn, so that there's a plan to look at. */
export const hasPlan = (plan: Plan): boolean => plan.floors.some((f) => f.rooms.length > 0 || f.spots.length > 0);

/** What a floor's plan covers. */
export function floorBox(plan: Plan, floor: Floor): Box {
  const outer: Point[] = plan.size ? [[0, 0], [plan.size.length, plan.size.width]] : [];
  return spanOf([...outer, ...floor.rooms.flatMap((r) => r.points), ...floor.spots.map((s) => s.at)]) ?? { x0: 0, y0: 0, x1: 8, y1: 6 };
}

// Measuring

/** The stretches of a horizontal line that are inside an outline. */
function inside(points: readonly Point[], y: number): [number, number][] {
  const cuts = points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length]!;
    return p[1] <= y !== q[1] <= y ? [p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0])] : [];
  });
  cuts.sort((a, b) => a - b);
  return cuts.flatMap((x, i): [number, number][] => (i % 2 === 0 && cuts[i + 1] !== undefined ? [[x, cuts[i + 1]!]] : []));
}

/** How many square metres two outlines share, closely enough to tell a mistake from a wall's thickness. */
export function shared(a: readonly Point[], b: readonly Point[]): number {
  const [s, t] = [spanOf(a), spanOf(b)];
  if (!s || !t) return 0;
  const [from, to] = [Math.max(s.y0, t.y0), Math.min(s.y1, t.y1)];
  if (to <= from || Math.min(s.x1, t.x1) <= Math.max(s.x0, t.x0)) return 0;
  const lines = Math.min(400, Math.max(20, Math.ceil((to - from) / 0.05)));
  const step = (to - from) / lines;
  let sum = 0;
  for (let i = 0; i < lines; i++) {
    const y = from + (i + 0.5) * step;
    for (const [a0, a1] of inside(a, y)) for (const [b0, b1] of inside(b, y)) sum += Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) * step;
  }
  return sum;
}

export function areaOf(points: readonly Point[]): number {
  return Math.abs(points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length]![1] - points[(i + 1) % points.length]![0] * y, 0)) / 2;
}

/** Somewhere in the middle of an outline that's really inside it. */
export function middleOf(points: readonly Point[]): Point {
  const box = spanOf(points)!;
  const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
  const rows = [0, 0.15, -0.15, 0.3, -0.3].map((by) => cy + by * (box.y1 - box.y0)).map((y) => ({ y, widest: inside(points, y).toSorted((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] }));
  const middle = rows[0]!.widest;
  if (middle && middle[0] < cx && cx < middle[1]) return [cx, cy];
  const best = rows.filter((r) => r.widest).toSorted((a, b) => b.widest![1] - b.widest![0] - (a.widest![1] - a.widest![0]))[0];
  return best ? [(best.widest![0] + best.widest![1]) / 2, best.y] : [cx, cy];
}

export const isInside = (points: readonly Point[], [x, y]: Point): boolean => inside(points, y).some(([a, b]) => a <= x && x <= b);

const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

/** Whether an outline goes across itself, as when its corners are in the wrong order. */
export const isTangled = (points: readonly Point[]): boolean =>
  points.some((a, i) => points.some((c, j) => j > i && crosses(a, points[(i + 1) % points.length]!, c, points[(j + 1) % points.length]!)));

export type Mistake =
  | { kind: "tangled"; room: Room }
  | { kind: "outside"; room: Room; by: number }
  | { kind: "overlap"; room: Room; other: Room; area: number };

/** What can't be right on a floor. */
export function mistakesOn(plan: Plan, { rooms }: Floor, places: readonly Place[]): Mistake[] {
  const mistakes: Mistake[] = [];
  for (const [i, room] of rooms.entries()) {
    if (isTangled(room.points)) mistakes.push({ kind: "tangled", room });
    if (plan.size) {
      const box = spanOf(room.points)!;
      const by = Math.max(-box.x0, -box.y0, box.x1 - plan.size.length, box.y1 - plan.size.width);
      if (by > 0.05) mistakes.push({ kind: "outside", room, by: round(by) });
    }
    for (const other of rooms.slice(0, i)) {
      // A cupboard may be drawn inside the room that it's in.
      if (parentOf(places, room.place)?.id === other.place.id || parentOf(places, other.place)?.id === room.place.id) continue;
      const area = shared(room.points, other.points);
      if (area > 0.15) mistakes.push({ kind: "overlap", room, other, area: round(area) });
    }
  }
  return mistakes;
}

// Adjusting

const NEAR = 0.06;

/**
 * Moves a wall of a room sideways, and with it every room on the other side of
 * it, so that no gap opens. Returns the rooms that change. Only walls along the
 * building's sides move like this.
 */
export function moveWall(rooms: readonly Room[], id: string, wall: number, by: number): { id: string; points: Point[] }[] {
  const room = rooms.find((r) => r.place.id === id);
  const axis = room && axisOf(room.points, wall);
  if (!room || axis === undefined) return [];
  const along = axis === 0 ? 1 : 0;
  const line = room.points[wall]![axis];
  const edges = rooms.flatMap((r) =>
    r.points.flatMap((p, i) => {
      const q = r.points[(i + 1) % r.points.length]!;
      const on = axisOf(r.points, i) === axis && Math.abs(p[axis] - line) < NEAR;
      return on ? [{ id: r.place.id, i, j: (i + 1) % r.points.length, from: Math.min(p[along], q[along]), to: Math.max(p[along], q[along]) }] : [];
    }),
  );
  // Those that share some of the wall, and those that share some of theirs.
  const moving = new Set(edges.filter((e) => e.id === id && e.i === wall));
  for (const edge of moving) for (const other of edges) if (other.from < edge.to - NEAR && edge.from < other.to - NEAR) moving.add(other);
  return rooms.flatMap((r) => {
    const corners = new Set([...moving].filter((e) => e.id === r.place.id).flatMap((e) => [e.i, e.j]));
    if (corners.size === 0) return [];
    const to = round(line + by);
    return [{ id: r.place.id, points: r.points.map((p, i): Point => (!corners.has(i) ? p : axis === 0 ? [to, p[1]] : [p[0], to])) }];
  });
}

/** Which way a wall moves: 0 for left and right, 1 for back and forth, undefined for one at an angle. */
export function axisOf(points: readonly Point[], wall: number): 0 | 1 | undefined {
  const [p, q] = [points[wall]!, points[(wall + 1) % points.length]!];
  const [dx, dy] = [Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])];
  return dx < NEAR && dy >= NEAR ? 0 : dy < NEAR && dx >= NEAR ? 1 : undefined;
}

/** A box for a room that isn't drawn yet, in a free corner of the floor if there is one. */
export function freeBox(plan: Plan, floor: Floor): Point[] {
  const { length, width } = plan.size ?? { length: 12, width: 12 };
  for (const side of [3, 2, 1.5]) {
    const w = Math.min(side, length);
    const d = Math.min(side, width);
    for (let y = 0; y + d <= width + 1e-6; y += 0.5) {
      for (let x = 0; x + w <= length + 1e-6; x += 0.5) {
        const box: Point[] = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
        if (floor.rooms.every((r) => shared(r.points, box) < 0.01)) return box;
      }
    }
  }
  return [[0, 0], [2, 0], [2, 2], [0, 2]];
}
