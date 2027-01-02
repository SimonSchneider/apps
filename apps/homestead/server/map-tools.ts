// What AI agents can draw: the buildings on the map, what's on the ground
// around them, the plans of their floors, and where things are. Each tool
// answers with what doesn't fit, so that the agent can correct itself.
import { Problem, type Input } from "../../../server/mcp.ts";
import type { Tools } from "../../../server/tools.ts";
import type { Store } from "platform/sync/store.ts";
import { inOrder, type Place, type Thing } from "../web/src/places.ts";
import { maxLength } from "../web/src/schema.ts";
import { buildingOf, isInside, mistakesOn, NO_SPOT, placesInBuilding, planOf, roomOf, shared, spotOf, type Plan } from "../web/src/plans.ts";
import { outlineOf, wallFor, type House } from "../web/src/house.ts";
import { newShape, plotOf, type Drawn } from "../web/src/plot.ts";
import {
  fewest, floorOf, GROUND_KINDS, GROUNDS, groundOf, INDOORS, LIMITS, onPlot, openingOf, OPENINGS, PAINTS, readPoints, ROOF_PAINTS, ROOFS, round, shapeOf, WALLS, writePoints,
  type GroundKind, type Opening, type OpeningShape, type Point, type Shape,
} from "../web/src/shapes.ts";
import { different, existing, filled, findProperty, idOf, line, object, property, several, sorted, toChange, upTo } from "./common.ts";

interface BuildingChange {
  place: string;
  on_map?: boolean;
  x?: number;
  y?: number;
  length?: number;
  width?: number;
  walls?: number;
  roof?: string;
  roof_height?: number;
  turned?: number;
  paint?: string;
  roof_paint?: string;
  footprint?: string;
  openings?: OpeningGiven[];
}

interface OpeningGiven {
  kind: string;
  wall?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  up?: number;
  floor?: number;
  turned?: number;
  length?: number;
}

interface GroundChange {
  id?: string;
  kind?: GroundKind;
  points?: number[][];
  size?: number;
  name?: string;
  place?: string;
}

interface FloorChange {
  property: string;
  building: string;
  floor: number;
  rooms?: { place: string; corners: number[][] }[];
  openings?: OpeningGiven[];
}

interface SpotGiven {
  thing: string;
  x?: number;
  y?: number;
  floor?: number;
}

const given = (points: number[][]): Point[] => points.map(([x, y]): Point => [x!, y!]);
const quoted = ({ name }: { name: string }) => `"${name}"`;
/** Only there if something doesn't fit. */
const fitting = (problems: string[]) => problems.length > 0 && { doesnt_fit: problems };

function findPlace(data: Store, scope: string, id: string): Place {
  const place = data.get("place", id);
  if (place?.scope !== scope) throw new Problem(`There's no place "${id}" in this property. read_property has those that there are, and set_places adds one.`);
  return place;
}

function findBuilding(data: Store, scope: string, id: string): Place {
  const place = findPlace(data, scope, id);
  if (place.kind !== "building") throw new Problem(`${quoted(place)} isn't a building, and only those have a shape and floor plans. set_places changes what it is.`);
  return place;
}

// Doors, windows and what else is in the walls

const openingsOf = (data: Store, building: Place): Opening[] => inOrder(data.all("opening", building.scope).filter((o) => o.place === building.id));
const isOutside = (o: { kind: string; wall?: string }): boolean => !!o.wall || o.kind === "chimney";

/** Puts what's given in place of what's there, and keeps what's the same. */
function replaceOpenings(data: Store, building: Place, were: Opening[], all: OpeningGiven[]): void {
  const now = Math.max(Date.now(), ...openingsOf(data, building).map((o) => (o.createdAt ?? 0) + 1));
  for (const [i, o] of all.entries()) {
    const fields = { kind: o.kind, wall: o.wall ?? "", x: o.x ?? null, y: o.y ?? null, width: o.width ?? null, height: o.height ?? null, up: o.up ?? null, floor: o.floor ?? null, turned: o.turned ?? null, length: o.length ?? null };
    const was = were[i];
    const changed = different(was, fields);
    if (!was) data.create("opening", building.scope, { ...fields, place: building.id, createdAt: now + i });
    else if (Object.keys(changed).length > 0) data.update(was, changed);
  }
  for (const row of were.slice(all.length)) data.remove(row);
}

function checkOutside(openings: OpeningGiven[]): void {
  for (const o of openings) {
    if (o.kind === "chimney") {
      if (o.wall) throw new Problem("A chimney is on the roof and in no wall. Give its x and y.");
    } else if (!o.wall) throw new Problem(`Say which wall the ${o.kind} is in. draw_floor has the doors inside.`);
    else if ((o.wall === "front" || o.wall === "back" ? o.x : o.y) === undefined) throw new Problem(`Say where in the ${o.wall} wall the ${o.kind} is: x for front and back, y for left and right.`);
  }
}

/** Openings that stick out of their wall, or are on top of each other. */
function wrongOpenings(building: Place, shape: Shape, house: House, rows: Opening[]): string[] {
  const walls = rows.filter((o) => o.wall).flatMap((row) => {
    const o = openingOf(row, shape);
    if (!o) return [];
    const along = o.wall === "front" || o.wall === "back";
    const spot = wallFor(house, o);
    if (!spot) return [];
    const axis = along ? 0 : 1;
    const end = (way: number) => spot.at[axis] + spot.along[axis] * way;
    // Where it was put, not where it's drawn, as that's kept inside the building.
    return [{ ...o, at: (along ? row.x : row.y) ?? (along ? o.x : o.y), from: end(spot.from), to: end(spot.to) }];
  });
  return walls.flatMap((o, i) => {
    const what = `The ${o.kind} at ${round(o.at)} m in the ${o.wall} wall of ${quoted(building)}`;
    const over = walls.slice(0, i).find((p) => p.wall === o.wall && Math.abs(p.from - o.from) < 0.01 && Math.abs(p.to - o.to) < 0.01 && Math.abs(p.at - o.at) < (p.width + o.width) / 2 - 0.01 && p.up < o.up + o.height - 0.01 && o.up < p.up + p.height - 0.01);
    return [
      ...(o.at - o.width / 2 < o.from - 0.01 || o.at + o.width / 2 > o.to + 0.01 ? [`${what} sticks out of the wall, which goes from ${round(o.from)} to ${round(o.to)} m.`] : []),
      // There's more wall under a gable than at the eaves.
      ...(o.up + o.height > shape.walls + (shape.roof === "flat" ? 0 : shape.roofHeight) + 0.01 ? [`${what} reaches above the roof.`] : []),
      ...(over ? [`${what} overlaps the ${over.kind} at ${round(over.at)} m.`] : []),
    ];
  });
}

const openingInShort = (data: Store) => ({ id, kind, wall, x, y, width, height, up, floor, turned, length }: OpeningShape) =>
  kind === "stairs"
    ? { kind, x, y, width, length, turned }
    : wall
      ? { kind, wall, ...filled(wall === "front" || wall === "back" ? { x, y: data.get("opening", id)?.y } : { x: data.get("opening", id)?.x, y }), width, height, up, floor }
      : { kind, x, y, width, ...(kind === "chimney" ? { height } : { turned }) };

// The map

function readMap(data: Store, scope: string) {
  findProperty(data, scope);
  const plot = plotOf(data, scope);
  const drawn = new Set(plot.buildings.map((b) => b.place.id));
  const left = sorted(data.all("place", scope).filter((p) => p.kind === "building" && !drawn.has(p.id)));
  const places = data.all("place", scope);
  const spots = data.all("thing", scope).flatMap((thing) => spotOf(places, thing) ?? []).filter((s) => !s.building);
  return {
    buildings: sorted(plot.buildings.map((b) => ({ ...b, id: b.place.id, name: b.place.name }))).map(({ id, name, place, shape, house, openings }) => {
      const { roofHeight, roofPaint, ...rest } = shape;
      return { place: id, name, ...rest, roof_height: roofHeight, roof_paint: roofPaint, footprint: place.footprint === "box" ? "box" : "plan", ...(house.followsPlan && { outline: outlineOf(house)[0]?.map(([x, y]) => [round(x), round(y)]) }), openings: openings.filter(isOutside).map(openingInShort(data)) };
    }),
    ...(left.length > 0 && { not_on_the_map: left.map(({ id, name }) => ({ place: id, name })) }),
    ground: plot.ground.map(({ id, kind, points, size, name, place }) => ({ id, kind, points, ...(GROUNDS[kind].as !== "area" && { size }), ...filled({ name, place }) })),
    ...(spots.length > 0 && { things: spots.map(({ thing, at: [x, y] }) => ({ thing: thing.id, name: thing.name, x, y })) }),
    ...fitting(wrongOnMap(data, scope)),
  };
}

/** How much ground two buildings share. Wings reach into each other, so what counts is the outline. */
function onEachOther(...both: [Pick<Drawn, "shape" | "house">, Pick<Drawn, "shape" | "house">]): number {
  const [these, those] = both.map(({ shape, house }) => outlineOf(house).map((points) => points.map((p) => onPlot(shape, p)))) as [Point[][], Point[][]];
  return these.reduce((sum, a) => sum + those.reduce((more, b) => more + shared(a, b), 0), 0);
}

function wrongOnMap(data: Store, scope: string): string[] {
  const { buildings } = plotOf(data, scope);
  return buildings.flatMap(({ place, shape, house }, i) => [
    ...buildings.slice(0, i).flatMap((other) => {
      const area = onEachOther({ shape, house }, other);
      return area > 0.5 ? [`${quoted(place)} and ${quoted(other.place)} stand on top of each other, by ${round(area)} m².`] : [];
    }),
    ...wrongOpenings(place, shape, house, openingsOf(data, place)),
  ]);
}

function drawBuildings(data: Store, scope: string, changes: BuildingChange[]) {
  toChange(data, scope);
  for (const { place: id, on_map, openings, roof_height: roofHeight, roof_paint: roofPaint, footprint, ...rest } of changes) {
    const place = findBuilding(data, scope, id);
    const shape = { ...rest, roofHeight, roofPaint, ...(footprint && { footprint: footprint === "box" ? "box" : "" }) };
    if (on_map === false) {
      // Its doors and windows stay, for when it's put back.
      data.update(place, { x: null, y: null });
      continue;
    }
    // One without a position stands next to the others, as when it's put on the map in the app.
    const isNew = shapeOf(place) === undefined;
    if (isNew && !((rest.length ?? place.length) && (rest.width ?? place.width))) throw new Problem(`Say how long and wide ${quoted(place)} is.`);
    const free = isNew ? newShape(plotOf(data, scope)) : undefined;
    const changed = different(place, { ...shape, x: rest.x ?? (place.x === null ? free?.x : undefined), y: rest.y ?? (place.y === null ? free?.y : undefined) });
    if (Object.keys(changed).length > 0) data.update(place, changed);
    if (openings) {
      checkOutside(openings);
      replaceOpenings(data, place, openingsOf(data, place).filter(isOutside), openings);
    }
  }
  return readMap(data, scope);
}

function drawGround(data: Store, scope: string, changes: GroundChange[], remove: string[]) {
  toChange(data, scope);
  let at = Math.max(Date.now(), ...data.all("ground", scope).map((g) => (g.createdAt ?? 0) + 1));
  for (const change of changes) {
    const known = existing(data, "ground", scope, change.id);
    const kind = change.kind ?? (known && groundOf(known)?.kind);
    if (!kind) throw new Problem("Say what kind of ground it is.");
    const points = change.points ? given(change.points) : readPoints(known?.points ?? "");
    if (points.length < fewest(kind)) throw new Problem(`${kind} takes ${fewest(kind)} points or more: ${{ area: "its corners", line: "where it starts, bends and ends", point: "where each one stands" }[GROUNDS[kind].as]}.`);
    const text = writePoints(points);
    if (text.length > maxLength.ground.points) throw new Problem(`That's too many points for one ${kind}. Draw it with fewer, or as several.`);
    const place = change.place === undefined ? undefined : change.place === "" ? null : findPlace(data, scope, change.place).id;
    const fields = different(known, { kind, points: text, size: change.size, name: line(change.name), place });
    if (!known) data.create("ground", scope, { ...fields, createdAt: at++ });
    else if (Object.keys(fields).length > 0) data.update(known, fields);
  }
  for (const id of new Set(remove)) data.remove(existing(data, "ground", scope, id)!);
  return readMap(data, scope);
}

// Floor plans

const floorName = (floor: number) => `floor ${floor}`;

/** How far a point is from the nearest wall of a room. */
function toWall(points: readonly Point[], [x, y]: Point): number {
  return Math.min(
    ...points.map(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]!;
      const [dx, dy] = [bx - ax, by - ay];
      const along = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - ax - along * dx, y - ay - along * dy);
    }),
  );
}

function wrongSpot(places: readonly Place[], plan: Plan, { thing, at, floor }: { thing: Thing; at: Point; floor: number }): string[] {
  const { size } = plan;
  if (size && (at[0] < 0 || at[1] < 0 || at[0] > size.length || at[1] > size.width)) return [`${quoted(thing)} has its spot outside ${quoted(plan.building)}.`];
  const room = places.find((p) => p.id === thing.place);
  const drawn = room && roomOf(room);
  if (!drawn) return [];
  if (drawn.floor !== floor) return [`${quoted(thing)} is in ${quoted(room)}, which is on ${floorName(drawn.floor)}, but its spot is on ${floorName(floor)}.`];
  // On the wall is in the room too.
  return isInside(drawn.points, at) || toWall(drawn.points, at) < 0.3 ? [] : [`${quoted(thing)} is in ${quoted(room)}, but its spot isn't.`];
}

function wrongOnPlan(data: Store, plan: Plan): string[] {
  const places = data.all("place", plan.building.scope);
  const rows = openingsOf(data, plan.building);
  return plan.floors.flatMap((floor) => [
    ...mistakesOn(plan, floor, places).map((m) =>
      m.kind === "overlap"
        ? `${quoted(m.room.place)} and ${quoted(m.other.place)} on ${floorName(floor.floor)} overlap by ${m.area} m².`
        : m.kind === "outside"
          ? `${quoted(m.room.place)} on ${floorName(floor.floor)} sticks out of the building by ${m.by} m.`
          : `The walls of ${quoted(m.room.place)} on ${floorName(floor.floor)} cross each other. Give its corners in order, around the room.`,
    ),
    ...floor.openings.filter((o) => !o.wall).flatMap((o) => {
      const row = rows.find((r) => r.id === o.id)!;
      const at: Point = [row.x ?? o.x, row.y ?? o.y];
      const what = `The ${o.kind} at ${round(at[0])}, ${round(at[1])} on ${floorName(floor.floor)}`;
      if (at[0] !== o.x || at[1] !== o.y) return [`${what} is outside the building.`];
      const inWall = o.kind === "stairs" || floor.rooms.some((r) => toWall(r.points, at) < 0.3);
      return inWall || floor.rooms.length === 0 ? [] : [`${what} isn't in the wall of any room.`];
    }),
    ...floor.spots.flatMap((spot) => wrongSpot(places, plan, spot)),
  ]);
}

function readPlans(data: Store, scope: string, id: string) {
  findProperty(data, scope);
  const building = findBuilding(data, scope, id);
  const plan = planOf(data, building);
  const places = data.all("place", scope);
  const rooms = placesInBuilding(places, building);
  const ids = new Set([building.id, ...rooms.map((r) => r.id)]);
  const inShort = (place: Place) => ({ place: place.id, name: place.name });
  const left = sorted(rooms.filter((r) => !roomOf(r)));
  const things = sorted(data.all("thing", scope).filter((t) => ids.has(t.place ?? "") && !spotOf(places, t)));
  return {
    building: building.id,
    name: building.name,
    ...(plan.size ?? { size: "Unknown. draw_buildings sets how long and wide it is" }),
    floors: plan.floors.map((floor) => ({
      floor: floor.floor,
      rooms: floor.rooms.map((r) => ({ ...inShort(r.place), corners: r.points })),
      openings: floor.openings.filter((o) => !o.wall).map(openingInShort(data)),
      outer_openings: floor.openings.filter((o) => o.wall).map(openingInShort(data)),
      things: floor.spots.map(({ thing, at: [x, y] }) => ({ thing: thing.id, name: thing.name, x, y })),
    })),
    ...(left.length > 0 && { rooms_not_drawn: left.map(inShort) }),
    ...(things.length > 0 && { things_without_a_spot: things.map((t) => ({ thing: t.id, name: t.name })) }),
    ...fitting(wrongOnPlan(data, plan)),
  };
}

function drawFloor(data: Store, { property: scope, building: id, floor, rooms = [], openings }: FloorChange) {
  toChange(data, scope);
  const building = findBuilding(data, scope, id);
  const inside = new Set(placesInBuilding(data.all("place", scope), building).map((p) => p.id));
  for (const room of rooms) {
    const place = findPlace(data, scope, room.place);
    if (!inside.has(place.id)) throw new Problem(`${quoted(place)} isn't a room in ${quoted(building)}. set_places puts it there.`);
    const corners = given(room.corners);
    if (corners.length > 0 && corners.length < 3) throw new Problem(`${quoted(place)} needs 3 corners or more, or none to take it off the plan.`);
    const outline = writePoints(corners);
    if (outline.length > maxLength.place.outline) throw new Problem(`${quoted(place)} has too many corners.`);
    const changed = different(place, { outline, floor });
    if (Object.keys(changed).length > 0) data.update(place, changed);
  }
  if (openings) {
    for (const o of openings) if (o.x === undefined || o.y === undefined) throw new Problem(`Say where the ${o.kind} is, with x and y.`);
    const were = openingsOf(data, building).filter((o) => !isOutside(o) && floorOf(o.floor) === floor);
    replaceOpenings(data, building, were, openings.map((o) => ({ ...o, floor })));
  }
  return readPlans(data, scope, id);
}

function placeThings(data: Store, scope: string, spots: SpotGiven[]) {
  toChange(data, scope);
  const places = data.all("place", scope);
  const placed = spots.map(({ thing: id, x, y, floor }) => {
    const thing = existing(data, "thing", scope, id)!;
    if ((x === undefined) !== (y === undefined)) throw new Problem(`Give both x and y for ${quoted(thing)}, or neither to take it off.`);
    const building = buildingOf(places, places.find((p) => p.id === thing.place));
    const at = building ? roomOf(places.find((p) => p.id === thing.place)!)?.floor : undefined;
    // On the floor of its room, unless the agent says otherwise.
    const fields = x === undefined || y === undefined ? NO_SPOT : { x: round(x), y: round(y), floor: building ? (floor ?? at ?? 0) : null, spotIn: building?.id ?? null };
    const changed = different(thing, fields);
    if (Object.keys(changed).length > 0) data.update(thing, changed);
    return { id, building };
  });
  const problems = placed.flatMap(({ id, building }) => {
    const spot = spotOf(places, data.get("thing", id)!);
    return spot && building ? wrongSpot(places, planOf(data, building), spot) : [];
  });
  return {
    things: placed.map(({ id, building }) => {
      const thing = data.get("thing", id)!;
      const spot = spotOf(places, thing);
      return { thing: id, name: thing.name, ...(spot ? { on: building ? { building: building.id, name: building.name, floor: spot.floor } : "the map", x: spot.at[0], y: spot.at[1] } : { on: "nothing" }) };
    }),
    ...fitting(problems),
  };
}

// Describing

const metres = ([minimum, maximum]: readonly [number, number], description?: string): Input => ({ type: "number", minimum, maximum, ...(description && { description }) });
const oneOf = (all: readonly string[], description?: string): Input => ({ type: "string", enum: [...all], ...(description && { description }) });
const pair = (limits: readonly [number, number]): Input => ({ type: "array", minItems: 2, maxItems: 2, items: metres(limits) });
const spot = [-10, 210] as const;
const kinds = (as: string) => GROUND_KINDS.filter((kind) => GROUNDS[kind].as === as).join(", ");
const floorInput: Input = { type: "integer", minimum: -5, maximum: 50, description: "0 is the ground floor, 1 the one above it, -1 the cellar" };
const buildingInput: Input = { type: "string", description: "The id of the building, from read_property" };
const turnedInside = metres(LIMITS.turned, "Degrees clockwise. At 0 it's in a wall that goes from left to right, and a door opens towards the front. For one in a wall from back to front, 90 or 270");

const outside: Input = {
  type: "array",
  maxItems: 100,
  description: "All the doors, windows, gates and chimneys that are seen from outside. They replace those that are there, so leave this out to keep them",
  items: object(
    {
      kind: oneOf(OPENINGS),
      wall: oneOf(WALLS, "The outer wall that it's in. Leave it out for a chimney"),
      x: metres([0, LIMITS.length[1]], "For front, back and chimneys: its middle, from the building's left as seen from the front. For left and right: only if several walls face that way, where the wall is"),
      y: metres([0, LIMITS.width[1]], "For left, right and chimneys: its middle, from the building's back. For front and back: only if several walls face that way, where the wall is"),
      width: metres(LIMITS.opening),
      height: metres(LIMITS.opening, "For a chimney, how far it's above the roof's top"),
      up: metres([0, 50], "From the ground to its lower edge. 0.9 for a window on the ground floor unless you say. A window upstairs needs it, such as 3.5"),
      floor: floorInput,
    },
    ["kind"],
  ),
};

const inside: Input = {
  type: "array",
  maxItems: 100,
  description: "All the doors, doorways without a door, and stairs between the rooms of this floor. They replace those that are there, so leave this out to keep them. Outer doors and windows are on the plan from draw_buildings",
  items: object(
    {
      kind: oneOf(INDOORS),
      x: metres(spot, "Its middle, from the building's left. For a door, on the wall between the rooms"),
      y: metres(spot, "Its middle, from the building's back"),
      width: metres(LIMITS.opening),
      turned: turnedInside,
      length: metres(LIMITS.opening, "How long stairs are. They go from back to front at turned 0"),
    },
    ["kind", "x", "y"],
  ),
};

export const mapTools: Tools["list"] = [
  {
    name: "read_map",
    title: "Read the map",
    readOnly: true,
    description: "What's drawn on a property's map: the shapes of the buildings and where they stand, the ground, things outdoors, and what doesn't fit.",
    input: object({ property }, ["property"]),
    call: ({ data }, args: { property: string }) => readMap(data, args.property),
  },
  {
    name: "draw_buildings",
    title: "Draw buildings on the map",
    destructive: true,
    description:
      "Sets the shape of buildings that are places already, and where they stand. Only give what changes. A building is a box with a roof, until the rooms on its ground floor are drawn with draw_floor: then its walls follow them, and wings and extensions get roofs of their own. So draw a house with wings as one place, and give the length and width of all of it. On the map, x goes east and y goes south, in metres from a point that you choose, such as the middle of the main house. Saves all or none, and returns the map with what doesn't fit.",
    input: object(
      {
        property,
        buildings: several("The buildings", {
          place: buildingInput,
          on_map: { type: "boolean", description: "false takes it off the map. Its measurements stay" },
          x: metres(LIMITS.position, "Where its middle stands, towards the east. Without x and y a new one stands next to the others"),
          y: metres(LIMITS.position, "Where its middle stands, towards the south. What's north of 0 is negative"),
          length: metres(LIMITS.length, "From its left to its right, with all its wings. The ridge of the roof goes this way if it's a box"),
          width: metres(LIMITS.width, "From its back to its front, with all its wings"),
          walls: metres(LIMITS.walls, "How high the walls are up to the roof, where they're highest. About 2.7 for each floor"),
          roof: oneOf(ROOFS),
          roof_height: metres(LIMITS.roofHeight, "From the top of the walls to the top of the roof"),
          turned: metres(LIMITS.turned, "Degrees clockwise, seen from above. At 0 its front faces south, at 90 west"),
          paint: oneOf(PAINTS, "The color of its walls"),
          roof_paint: oneOf(ROOF_PAINTS, "The color of its roof"),
          footprint: oneOf(["plan", "box"], "plan unless you say: its walls follow the rooms on its plan, once they reach all its sides. box keeps it a box"),
          openings: outside,
        }, ["place"]),
      },
      ["property", "buildings"],
    ),
    call: ({ data }, args: { property: string; buildings: BuildingChange[] }) => drawBuildings(data, args.property, args.buildings),
  },
  {
    name: "draw_ground",
    title: "Draw the ground on the map",
    destructive: true,
    description:
      "Adds what's on the ground around the buildings, or changes what you give the id of, in the same metres as the buildings. Areas are drawn in the order they were added, so draw the grass before what's on it. Keep it simple: the lawn, the water, the drive, and some trees say enough. Saves all or none, and returns the map.",
    input: object(
      {
        property,
        ground: {
          type: "array",
          maxItems: 100,
          description: "What to add or change",
          items: object({
            id: idOf("piece of ground"),
            kind: oneOf(GROUND_KINDS, `Areas: ${kinds("area")}. Lines: ${kinds("line")}. One at each point: ${kinds("point")}`),
            points: { type: "array", minItems: 1, maxItems: 200, items: pair(LIMITS.position), description: "[x, y] for each corner of an area in order, each bend of a line, or each tree" },
            size: metres(LIMITS.size, "How wide a line is, or how tall the trees are"),
            name: upTo(maxLength.ground.name),
            place: { type: "string", description: "The id of the place that it is, such as the garden, which then opens from the map. Empty for none" },
          }),
        },
        remove: { type: "array", maxItems: 100, items: { type: "string" }, description: "Ids of ground to take off the map, for everyone" },
      },
      ["property"],
    ),
    call: ({ data }, args: { property: string; ground?: GroundChange[]; remove?: string[] }) => drawGround(data, args.property, args.ground ?? [], args.remove ?? []),
  },
  {
    name: "read_plans",
    title: "Read floor plans",
    readOnly: true,
    description: "The floor plans of a building: its rooms' corners, doors, stairs and things, which rooms and things aren't on them yet, and what doesn't fit.",
    input: object({ property, building: buildingInput }, ["property", "building"]),
    call: ({ data }, args: { property: string; building: string }) => readPlans(data, args.property, args.building),
  },
  {
    name: "draw_floor",
    title: "Draw a floor plan",
    destructive: true,
    description:
      "Draws rooms, doors and stairs on a floor of a building. Rooms have to be places in the building already. Everything is in metres from the building's back left corner, as if it wasn't turned: x goes to its right, up to its length, and y to its front, up to its width. Rooms that are next to each other share the same wall, without a gap. The building on the map gets its walls from the rooms on floor 0, and lower parts from where the floors above don't reach, so draw every room, also halls, porches and extensions. Saves all or none, and returns the plans with what doesn't fit.",
    input: object(
      {
        property,
        building: buildingInput,
        floor: floorInput,
        rooms: {
          type: "array",
          maxItems: 100,
          description: "Rooms to draw or change. The others stay",
          items: object(
            {
              place: { type: "string", description: "The id of the room" },
              corners: { type: "array", maxItems: 100, items: pair(spot), description: "[x, y] for each corner, in order around the room. None takes it off the plan" },
            },
            ["place", "corners"],
          ),
        },
        openings: inside,
      },
      ["property", "building", "floor"],
    ),
    call: ({ data }, args: FloorChange) => drawFloor(data, args),
  },
  {
    name: "place_things",
    title: "Put things on their spots",
    destructive: true,
    description:
      "Shows where things are, on the plan of the building that they're in, or on the map for those that are in none. Things that people look for in a hurry matter most, such as the main valve, the fuse box and the fire extinguisher. Only for spots that the user told you. set_things says which place a thing is in, and moving it there takes away its spot.",
    input: object(
      {
        property,
        things: several("The things", {
          thing: { type: "string", description: "The id of the thing" },
          x: metres(LIMITS.position, "As for rooms in a building, and as for buildings outdoors. Leave out x and y to take it off"),
          y: metres(LIMITS.position),
          floor: { ...floorInput, description: "The floor, if it isn't that of its room" },
        }, ["thing"]),
      },
      ["property", "things"],
    ),
    call: ({ data }, args: { property: string; things: SpotGiven[] }) => placeThings(data, args.property, args.things),
  },
];
