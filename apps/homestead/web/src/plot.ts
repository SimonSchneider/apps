// Everything that's on a property's map, read from what people or an assistant put in.
import type { Store } from "platform/sync/store.ts";
import { houseOf, type House, type RoomShape } from "./house.ts";
import type { Place } from "./places.ts";
import { placesInBuilding, roomOf } from "./plans.ts";
import { corners, groundOf, openingOf, round, shapeOf, spanOf, type GroundShape, type OpeningShape, type Shape } from "./shapes.ts";

/** The rooms that a building gets its shape from. Someone may have said that it's a box. */
export const roomsFor = (places: readonly Place[], building: Place): RoomShape[] => (building.footprint === "box" ? [] : placesInBuilding(places, building).flatMap((p) => roomOf(p) ?? []));

export interface Drawn {
  place: Place;
  shape: Shape;
  openings: OpeningShape[];
  house: House;
}

/** Everything that's on a property's map. */
export interface Plot {
  buildings: Drawn[];
  ground: GroundShape[];
}

export function plotOf(store: Store, property: string): Plot {
  const openings = store.all("opening", property);
  const places = store.all("place", property);
  return {
    buildings: places.flatMap((place) => {
      const shape = shapeOf(place);
      return shape ? [{ place, shape, openings: openings.filter((o) => o.place === place.id).flatMap((o) => openingOf(o, shape) ?? []), house: houseOf(shape, roomsFor(places, place)) }] : [];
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
