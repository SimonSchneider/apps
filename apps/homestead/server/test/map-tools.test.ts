import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptInvite, createInvite } from "../../../../server/sharing.ts";
import { VIEWER } from "../../../../server/store.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

interface Building {
  place: string;
  name: string;
  x: number;
  y: number;
  length: number;
  roof: string;
  footprint: string;
  outline?: number[][];
  openings: { kind: string; wall?: string; x?: number; y?: number }[];
}
interface PropertyMap {
  buildings: Building[];
  not_on_the_map?: { name: string }[];
  ground: { id: string; kind: string; points: number[][]; size?: number; name?: string }[];
  things?: { name: string }[];
  doesnt_fit?: string[];
}
interface Plans {
  length?: number;
  floors: { floor: number; rooms: { name: string; corners: number[][] }[]; openings: { kind: string }[]; outer_openings: object[]; things: { name: string; x: number; y: number }[] }[];
  rooms_not_drawn?: { name: string }[];
  things_without_a_spot?: { name: string }[];
  doesnt_fit?: string[];
}
interface Placed {
  things: { on: unknown; x?: number }[];
  doesnt_fit?: string[];
}

/** A house with a hall and a kitchen, a barn, and a fuse box in the hall. */
async function home() {
  const server = start(app);
  const anna = new Person(app, server, "Anna");
  const { id: property } = await anna.use<{ id: string }>("set_property", { name: "The cottage" });
  const use = <T>(tool: string, args: object = {}) => anna.use<T>(tool, { property, ...args });
  const add = async (tool: string, key: string, ...rows: object[]) => (await use<Record<string, { id: string }[]>>(tool, { [key]: rows }))[key]!.map((r) => r.id);
  const [house, barn] = (await add("set_places", "places", { name: "House" }, { name: "Barn" })) as [string, string];
  const [hall, kitchen] = (await add("set_places", "places", { name: "Hall", inside: house }, { name: "Kitchen", inside: house })) as [string, string];
  const [fuses] = (await add("set_things", "things", { name: "Fuse box", place: hall })) as [string];
  const buildings = (...buildings: object[]) => use<PropertyMap>("draw_buildings", { buildings });
  const ground = (args: object) => use<PropertyMap>("draw_ground", args);
  const floor = (args: object) => use<Plans>("draw_floor", { building: house, floor: 0, ...args });
  const place = (...things: object[]) => use<Placed>("place_things", { things });
  const plans = (building = house) => use<Plans>("read_plans", { building });
  return { server, anna, property, use, house, barn, hall, kitchen, fuses, buildings, ground, floor, place, plans, map: () => use<PropertyMap>("read_map") };
}

const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

test("an agent draws the buildings and the ground, and sees what doesn't fit", async () => {
  const { house, barn, hall, buildings, ground, map } = await home();
  assert.deepEqual(await map(), { buildings: [], not_on_the_map: [{ place: barn, name: "Barn" }, { place: house, name: "House" }], ground: [] });
  const openings = [{ kind: "door", wall: "front", x: 2 }, { kind: "window", wall: "right", y: 3 }, { kind: "chimney", x: 4, y: 3 }];
  const first = await buildings({ place: house, x: 0, y: 0, length: 9, width: 6, roof: "hip", openings });
  assert.deepEqual([first.doesnt_fit, first.buildings[0]!.roof, first.buildings[0]!.openings.map((o) => [o.kind, o.wall])], [undefined, "hip", [["door", "front"], ["window", "right"], ["chimney", undefined]]]);

  // Without a position it stands next to the others. What isn't said stays.
  const second = await buildings({ place: barn, length: 12, width: 8 }, { place: house, length: 10 });
  assert.equal(second.doesnt_fit, undefined);
  const [drawnBarn, drawnHouse] = second.buildings;
  assert.ok(drawnBarn!.x > 9);
  assert.deepEqual([drawnHouse!.length, drawnHouse!.roof, drawnHouse!.openings.length], [10, "hip", 3]);

  const wrong = await buildings({ place: barn, x: 3, y: 2, openings: [{ kind: "gate", wall: "front", x: 0.5 }, { kind: "window", wall: "back", x: 3 }, { kind: "window", wall: "back", x: 3.5 }, { kind: "window", wall: "left", y: 4, up: 20 }] });
  assert.equal(wrong.doesnt_fit!.length, 4);
  for (const [i, why] of [/gate at 0.5 m .* sticks out/, /overlaps the window at 3 m/, /above the roof/, /on top of each other/].entries()) assert.match(wrong.doesnt_fit![i]!, why);
  const off = await buildings({ place: barn, on_map: false });
  assert.deepEqual([off.buildings.map((b) => b.name), off.not_on_the_map!.map((b) => b.name)], [["House"], ["Barn"]]);

  const drawn = await ground({ ground: [{ kind: "grass", points: box(-20, -20, 20, 20) }, { kind: "path", points: [[0, 5], [0, 20]], name: "The drive" }] });
  const [grass, path] = drawn.ground;
  assert.deepEqual([grass!.points, path!.name, path!.size], [box(-20, -20, 20, 20), "The drive", 1.5]);
  const after = await ground({ ground: [{ id: path!.id, size: 3 }], remove: [grass!.id] });
  assert.deepEqual(after.ground, [{ ...path, size: 3 }]);

  const before = JSON.stringify(await map());
  for (const [attempt, why] of [
    [() => buildings({ place: hall, x: 0 }), /isn't a building/],
    [() => buildings({ place: "no-such-id" }), /no place/],
    [() => buildings({ place: house, roof: "dome" }), /must be one of gable/],
    [() => buildings({ place: house, x: 50, openings: [{ kind: "window" }] }), /which wall/],
    [() => buildings({ place: house, openings: [{ kind: "window", wall: "left", x: 2 }] }), /Say where in the left wall/],
    [() => ground({ ground: [{ kind: "water", points: [[0, 0], [1, 1]] }] }), /3 points or more/],
    [() => ground({ ground: [{ points: [[0, 0]] }] }), /what kind/],
    [() => ground({ remove: ["no-such-id"] }), /no ground/],
  ] as const) await assert.rejects(attempt(), why);
  assert.equal(JSON.stringify(await map()), before);
});

test("an agent draws a floor plan and puts things on it", async () => {
  const { house, barn, hall, kitchen, fuses, buildings, floor, place, plans } = await home();
  const empty = await plans();
  assert.deepEqual([empty.rooms_not_drawn!.map((r) => r.name), empty.things_without_a_spot!.map((t) => t.name)], [["Hall", "Kitchen"], ["Fuse box"]]);
  await buildings({ place: house, length: 9, width: 6, openings: [{ kind: "door", wall: "front", x: 2 }] });

  const wrong = await floor({ rooms: [{ place: hall, corners: box(0, 0, 4, 6) }, { place: kitchen, corners: box(3, 0, 10, 6) }], openings: [{ kind: "door", x: 7, y: 3 }] });
  assert.deepEqual(wrong.doesnt_fit, ['"Kitchen" on floor 0 sticks out of the building by 1 m.', '"Kitchen" and "Hall" on floor 0 overlap by 6 m².', "The door at 7, 3 on floor 0 isn't in the wall of any room."]);
  const right = await floor({ rooms: [{ place: kitchen, corners: box(4, 0, 9, 6) }], openings: [{ kind: "door", x: 4, y: 3, turned: 90 }, { kind: "stairs", x: 1, y: 2 }] });
  assert.equal(right.doesnt_fit, undefined);
  assert.equal(right.rooms_not_drawn, undefined);
  assert.deepEqual(right.floors.map((f) => [f.rooms.map((r) => r.name).sort(), f.openings.map((o) => o.kind), f.outer_openings.length]), [[["Hall", "Kitchen"], ["door", "stairs"], 1]]);
  // The outer doors aren't touched by the plan, nor the inner ones by the map.
  await buildings({ place: house, openings: [] });
  assert.deepEqual((await plans()).floors.map((f) => [f.openings.length, f.outer_openings.length]), [[2, 0]]);

  const placed = await place({ thing: fuses, x: 1, y: 5 });
  assert.deepEqual(placed, { things: [{ thing: fuses, name: "Fuse box", on: { building: house, name: "House", floor: 0 }, x: 1, y: 5 }] });
  assert.match((await place({ thing: fuses, x: 7, y: 5 })).doesnt_fit![0]!, /is in "Hall", but its spot isn't/);
  assert.match((await place({ thing: fuses, x: 1, y: 5, floor: 1 })).doesnt_fit![0]!, /on floor 0, but its spot is on floor 1/);
  assert.match((await place({ thing: fuses, x: 100, y: 5 })).doesnt_fit![0]!, /outside "House"/);

  for (const [attempt, why] of [
    [() => floor({ building: barn, rooms: [{ place: hall, corners: box(0, 0, 1, 1) }] }), /isn't a room in "Barn"/],
    [() => floor({ rooms: [{ place: hall, corners: [[0, 0], [1, 1]] }] }), /3 corners/],
    [() => floor({ rooms: [{ place: hall, corners: [[0, 0, 0]] }] }), /more than 2 items/],
    [() => floor({ building: hall }), /isn't a building/],
    [() => place({ thing: fuses, x: 1 }), /both x and y/],
    [() => place({ thing: "no-such-id", x: 1, y: 1 }), /no thing/],
  ] as const) await assert.rejects(attempt(), why);

  const tangled = await floor({ rooms: [{ place: hall, corners: [[0, 0], [4, 6], [4, 0], [0, 6]] }] });
  assert.match(tangled.doesnt_fit![0]!, /walls of "Hall" .* cross/);
  assert.deepEqual((await floor({ rooms: [{ place: hall, corners: [] }] })).rooms_not_drawn!.map((r) => r.name), ["Hall"]);
});

test("a building gets its walls from its plan, and what's said about them goes by those", async () => {
  const { house, barn, hall, kitchen, buildings, floor, map } = await home();
  await buildings({ place: house, x: 0, y: 0, length: 12, width: 10 }, { place: barn, x: 4, y: 3.5, length: 3, width: 2 });
  assert.match((await map()).doesnt_fit![0]!, /on top of each other/);
  await floor({ rooms: [{ place: hall, corners: box(0, 0, 12, 6) }, { place: kitchen, corners: box(0, 6, 5, 10) }] });
  const drawn = await map();
  const at = (from: PropertyMap) => from.buildings.find((b) => b.place === house)!;
  assert.equal(drawn.doesnt_fit, undefined);
  assert.deepEqual([at(drawn).footprint, at(drawn).outline!.length], ["plan", 6]);

  const openings = [{ kind: "door", wall: "front", x: 5.2 }, { kind: "window", wall: "right", y: 8 }, { kind: "window", wall: "front", x: 8, y: 6 }];
  const wrong = await buildings({ place: house, openings });
  assert.equal(wrong.doesnt_fit!.length, 1);
  assert.match(wrong.doesnt_fit![0]!, /door at 5.2 m .* from 5 to 12 m/);
  assert.deepEqual(at(wrong).openings.map(({ x, y }) => [x, y]), [[5.2, undefined], [undefined, 8], [8, 6]]);

  const boxed = at(await buildings({ place: house, footprint: "box" }));
  assert.deepEqual([boxed.footprint, boxed.outline], ["box", undefined]);
  assert.equal(at(await buildings({ place: house, footprint: "plan" })).outline!.length, 6);
});

test("what an agent moves leaves its spot and its walls", async () => {
  const { use, barn, hall, kitchen, fuses, floor, place, plans, map } = await home();
  await floor({ rooms: [{ place: hall, corners: box(0, 0, 4, 6) }, { place: kitchen, corners: box(4, 0, 9, 6) }] });
  await place({ thing: fuses, x: 1, y: 5 });
  await use("set_things", { things: [{ id: fuses, place: hall, make: "ABB" }] });
  assert.equal((await plans()).floors[0]!.things.length, 1);
  await use("set_things", { things: [{ id: fuses, place: kitchen }] });
  assert.deepEqual((await plans()).things_without_a_spot!.map((t) => t.name), ["Fuse box"]);
  await use("set_things", { things: [{ id: fuses, place: "" }] });
  assert.deepEqual((await place({ thing: fuses, x: -30, y: 12 })).things[0]!.on, "the map");
  assert.deepEqual((await map()).things, [{ thing: fuses, name: "Fuse box", x: -30, y: 12 }]);
  assert.deepEqual((await place({ thing: fuses })).things[0]!.on, "nothing");

  await use("set_places", { places: [{ id: kitchen, inside: barn }] });
  assert.deepEqual((await plans(barn)).rooms_not_drawn!.map((r) => r.name), ["Kitchen"]);
  assert.deepEqual((await plans()).floors[0]!.rooms.map((r) => r.name), ["Hall"]);
});

test("someone who only views can't have an agent draw", async () => {
  const { server, anna, property, house } = await home();
  const bert = new Person(app, server, "Bert");
  acceptInvite(server.store, bert.id, createInvite(server.store, anna.id, property, VIEWER));
  await bert.use("read_map", { property });
  for (const [tool, args] of [["draw_buildings", { buildings: [{ place: house, x: 1 }] }], ["draw_ground", {}], ["draw_floor", { building: house, floor: 0 }], ["place_things", { things: [{ thing: "x" }] }]] as const)
    await assert.rejects(bert.use(tool, { property, ...args }), /not change it/);
});
