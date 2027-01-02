import assert from "node:assert/strict";
import { test } from "node:test";
import { houseOf, outlineOf, roofOver, wallFor, type RoomShape } from "../src/house.ts";
import type { Point } from "../src/shapes.ts";

const shape = { length: 12, width: 10, walls: 2.8, roof: "gable", roofHeight: 2.2 } as const;
const room = (x0: number, y0: number, x1: number, y1: number, floor = 0): RoomShape => ({ points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], floor });
const angle = [room(0, 0, 7, 6), room(7, 0, 12, 6), room(0, 6, 5, 10)];
/** How much ground the outlines go around. */
const ground = (outlines: Point[][]) => outlines.reduce((sum, points) => sum + Math.abs(points.reduce((all, [x, y], i) => all + x * points[(i + 1) % points.length]![1] - points[(i + 1) % points.length]![0] * y, 0)) / 2, 0);
const about = (a: number, b: number, by = 0.05) => assert.ok(Math.abs(a - b) <= by, `${a} isn't about ${b}`);

test("a house is a box until its plan says otherwise", () => {
  for (const rooms of [[], [room(0, 0, 4, 4)], [room(0, 0, 12, 10)], [room(0, 0, 12, 5), room(0, 5, 12, 10)], [room(0, 0, 12, 10, 1)]]) {
    const house = houseOf(shape, rooms);
    assert.deepEqual([house.followsPlan, house.wings.length], [false, 1]);
    about(ground(outlineOf(house)), 120);
  }
  // Neither walls with some thickness nor a stairwell that nobody drew make it another shape.
  assert.equal(houseOf(shape, [room(0.2, 0.2, 5.9, 9.8), room(6.1, 0.2, 11.8, 9.8)]).followsPlan, false);
  assert.equal(houseOf(shape, [room(0, 0, 12, 4), room(0, 4, 5, 8), room(6, 4, 12, 8), room(0, 8, 12, 10)]).wings.length, 1);
});

test("walls go around the rooms, whatever shape they make", () => {
  const corners = (rooms: RoomShape[], of: object = shape) => outlineOf(houseOf({ ...shape, ...of }, rooms)).map((points) => points.length);
  const house = houseOf(shape, angle);
  assert.deepEqual([house.followsPlan, house.wings.length, corners(angle)], [true, 2, [6]]);
  about(ground(outlineOf(house)), 92);
  assert.deepEqual(corners([room(0, 0, 12, 5), room(4, 5, 8, 10)]), [8]);
  assert.deepEqual(corners([room(0, 0, 12, 4), room(0, 4, 4, 10), room(8, 4, 12, 10)]), [8]);
  assert.deepEqual(corners([{ floor: 0, points: [[0, 0], [12, 0], [12, 7], [9, 10], [0, 10]] }]), [5]);
});

test("every part has a roof, and where there's no floor above it's lower", () => {
  const [main, wing] = houseOf(shape, angle).wings;
  about(main!.top, 5);
  assert.ok(wing!.top > 2.8 && wing!.top <= main!.top);
  // The same slope: a narrower wing has a lower ridge.
  about((wing!.top - 2.8) / 2.5, (main!.top - 2.8) / 3);
  assert.ok(roofOver(main!, [6, 3]) > roofOver(main!, [6, 0.1]));

  const tall = houseOf({ ...shape, walls: 5.4 }, [room(0, 0, 7, 10), room(7, 0, 12, 10), room(0, 0, 7, 10, 1)]);
  assert.deepEqual(tall.wings.map((w) => Math.round(w.walls * 10) / 10), [5.4, 2.7]);
  for (const roof of ["hip", "lean-to", "flat"] as const) for (const w of houseOf({ ...shape, roof }, angle).wings) assert.ok(Number.isFinite(w.top) && w.top >= w.walls - 0.01, roof);
});

test("a door is in the wall that's there", () => {
  const house = houseOf(shape, angle);
  const at = (wall: "front" | "back" | "left" | "right", x: number, y: number) => wallFor(house, { wall, x, y, up: 0, height: 2 })!;
  about(at("front", 2, 5).at[1], 10);
  const inner = at("front", 9, 5);
  about(inner.at[1], 6);
  about(inner.at[0] + inner.from, 5);
  about(inner.at[0] + inner.to, 12);
  about(at("right", 6, 8).at[0], 5);
  about(at("right", 6, 2).at[0], 12);
  assert.deepEqual(at("back", 9, 5).n.map(Math.round), [0, -1]);
});
