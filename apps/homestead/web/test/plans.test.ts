import assert from "node:assert/strict";
import { test } from "node:test";
import type { Place, Thing } from "../src/places.ts";
import { afterMove, areaOf, buildingOf, freeBox, isInside, isTangled, middleOf, mistakesOn, moveWall, shared, spotOf, type Plan, type Room } from "../src/plans.ts";
import { readPoints, type Point } from "../src/shapes.ts";

const place = (id: string, inside: string | null = null, kind = "room"): Place => ({ id, scope: "p", name: id, inside, kind, outline: "", floor: null }) as Place;
const room = (id: string, outline: string, inside: string | null = "house"): Room => ({ place: place(id, inside), points: readPoints(outline), floor: 0 });
const house = place("house", null, "building");
const floor = (...rooms: Room[]) => ({ floor: 0, rooms, openings: [], spots: [] });
const plan = (...rooms: Room[]): Plan => ({ building: house, size: { length: 9, width: 6 }, house: undefined, floors: [floor(...rooms)] });
const box = (x: number, y: number, w: number, d: number): Point[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.05, `${a} isn't about ${b}`);

test("outlines are measured, also those that aren't boxes", () => {
  const angle = readPoints("0,0 4,0 4,2 2,2 2,4 0,4");
  assert.equal(areaOf(angle), 12);
  near(shared(angle, box(2, 2, 2, 2)), 0);
  near(shared(angle, box(1, 1, 2, 2)), 3);
  near(shared(box(0, 0, 4, 3), box(4, 0, 2, 3)), 0);
  assert.ok(isInside(angle, [1, 3]) && !isInside(angle, [3, 3]));
  // The name of a room goes where the room is.
  for (const shape of [angle, readPoints("0,0 6,0 6,6 5,6 5,1 1,1 1,6 0,6"), box(1, 1, 2, 2)]) assert.ok(isInside(shape, middleOf(shape)));
  assert.ok(isTangled(readPoints("0,0 4,4 4,0 0,4")) && !isTangled(angle));
});

test("what can't be right on a floor is found", () => {
  const all = (...rooms: Room[]) => mistakesOn(plan(...rooms), floor(...rooms), [house, ...rooms.map((r) => r.place)]);
  assert.deepEqual(all(room("kitchen", "0,0 4,0 4,6 0,6"), room("hall", "4,0 9,0 9,6 4,6")), []);
  assert.deepEqual(all(room("hall", "4,0 9.500,0 9.500,6 4,6")).map((m) => m.kind === "outside" && m.by), [0.5]);
  assert.deepEqual(all(room("kitchen", "0,0 4,0 4,6 0,6"), room("hall", "3,0 9,0 9,6 3,6")).map((m) => m.kind), ["overlap"]);
  assert.deepEqual(all(room("kitchen", "0,0 4,0 0,6 4,6")).map((m) => m.kind), ["tangled"]);
  // A pantry inside the kitchen that it's in is fine.
  assert.deepEqual(all(room("kitchen", "0,0 4,0 4,6 0,6"), room("pantry", "0,0 1,0 1,1 0,1", "kitchen")), []);
});

test("a wall moves for the rooms on both its sides", () => {
  const rooms = [room("bedroom", "0,0 4,0 4,3 0,3"), room("kitchen", "0,3 4,3 4,6 0,6"), room("hall", "4,0 6,0 6,6 4,6"), room("far", "6,0 9,0 9,6 6,6")];
  const moved = (id: string, wall: number, by: number) => Object.fromEntries(moveWall(rooms, id, wall, by).map((r) => [r.id, r.points]));
  // The hall's left wall is also that of the two rooms next to it.
  assert.deepEqual(moved("bedroom", 1, 0.5), { bedroom: box(0, 0, 4.5, 3), kitchen: box(0, 3, 4.5, 3), hall: box(4.5, 0, 1.5, 6) });
  assert.deepEqual(moved("kitchen", 0, -1), { bedroom: box(0, 0, 4, 2), kitchen: box(0, 2, 4, 4) });
  assert.deepEqual(moved("far", 1, 1), { far: box(6, 0, 4, 6) });
  assert.deepEqual(moveWall([room("odd", "0,0 4,1 0,3")], "odd", 0, 1), []);
  assert.deepEqual(moveWall(rooms, "gone", 0, 1), []);
});

test("a thing's spot counts only in the building that it's in", () => {
  const barn = place("barn", null, "building");
  const places = [house, barn, place("hall", "house"), place("yard", null, "outdoors")];
  const thing = (at: string | null, spotIn: string | null) => ({ id: "t", place: at, x: 1, y: 2, floor: null, spotIn }) as Thing;
  assert.equal(spotOf(places, thing("hall", "house"))?.building?.id, "house");
  assert.equal(spotOf(places, thing("barn", "house")), undefined);
  assert.equal(spotOf(places, thing("yard", "house")), undefined);
  assert.deepEqual(spotOf(places, thing("yard", null))?.at, [1, 2]);
  assert.equal(spotOf(places, { ...thing("hall", "house"), y: null }), undefined);
  assert.equal(buildingOf(places, undefined), undefined);
  const hall = { ...places[2]!, outline: "0,0 1,0 1,1" };
  assert.deepEqual([afterMove(places, hall, "barn"), afterMove(places, hall, "house")], [{ outline: "" }, {}]);
});

test("a room that isn't drawn yet gets a free spot", () => {
  const kitchen = room("kitchen", "0,0 4,0 4,6 0,6");
  const free = freeBox(plan(kitchen), floor(kitchen));
  assert.equal(shared(free, kitchen.points), 0);
  assert.equal(areaOf(free), 9);
  assert.ok(areaOf(freeBox(plan(), floor(room("all", "0,0 9,0 9,6 0,6")))) > 0);
});
