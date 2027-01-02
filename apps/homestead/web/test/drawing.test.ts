import assert from "node:assert/strict";
import { test } from "node:test";
import { drawAlone, drawMap, roofAt } from "../src/drawing.ts";
import { houseOf } from "../src/house.ts";
import type { Place } from "../src/places.ts";
import { newShape, type Drawn } from "../src/plot.ts";
import { corners, groundOf, onPlot, openingOf, readPoints, shapeOf, spanOf, writePoints, type Ground, type GroundShape, type Opening, type OpeningShape, type Point, type Shape } from "../src/shapes.ts";

const shape: Shape = { x: 0, y: 0, length: 9, width: 6, walls: 3, roof: "gable", roofHeight: 2.4, turned: 0, paint: "red", roofPaint: "grey" };
const building = (id: string, changed: Partial<Shape> = {}): Drawn => ({ place: { id, name: id } as Place, shape: { ...shape, ...changed }, openings: [], house: houseOf({ ...shape, ...changed }) });
const window = (wall: OpeningShape["wall"]): OpeningShape => ({ id: wall, kind: "window", wall, x: 2, y: 2, width: 1.2, height: 1.1, up: 0.9, floor: 0, turned: 0, length: 1 });
const close = (a: Point, b: Point) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]!) < 1e-6, `${a} isn't ${b}`));
const order = (...buildings: Drawn[]) => drawMap({ buildings, ground: [] }).standing.map((s) => s.id);

test("a building is on the map once it has a spot and a size, and the rest has something usual", () => {
  const place = { x: 1, y: 2, length: 9, width: 6, walls: null, roof: "", roofHeight: null, turned: null, paint: "", roofPaint: "" };
  assert.deepEqual(shapeOf(place), { x: 1, y: 2, length: 9, width: 6, walls: 2.7, roof: "gable", roofHeight: 2.4, turned: 0, paint: "red", roofPaint: "grey" });
  assert.equal(shapeOf({ ...place, x: null }), undefined);
  assert.equal(shapeOf({ ...place, width: 0 }), undefined);
  // What another version knows, or nobody can mean, doesn't break the drawing.
  const odd = shapeOf({ ...place, roof: "onion", paint: "gold", walls: -4, length: 1e9 })!;
  assert.deepEqual([odd.roof, odd.paint, odd.walls, odd.length], ["gable", "red", 0.3, 200]);
});

test("points are read as they're written, and what isn't one is left out", () => {
  assert.deepEqual(readPoints("0,0 4.5,-1  4.5,3"), [[0, 0], [4.5, -1], [4.5, 3]]);
  assert.deepEqual(readPoints(" 1,2 x,3 4 5, ,6 7,8,9 "), [[1, 2]]);
  assert.equal(writePoints([[0.1 + 0.2, -0.001], [4, 2.555]]), "0.3,0 4,2.56");
});

test("what's on the ground needs enough points, and a kind that's known", () => {
  const ground = (kind: string, points: string) => groundOf({ id: "g", kind, points, size: null, name: "", place: null } as Ground);
  assert.equal(ground("grass", "0,0 1,0"), undefined);
  assert.equal(ground("lava", "0,0 1,0 1,1"), undefined);
  assert.equal(ground("toString", "0,0 1,0 1,1"), undefined);
  assert.equal(ground("path", "0,0 1,0")?.size, 1.5);
});

test("doors and windows stay inside their building", () => {
  const opening = (fields: Partial<Opening>) => openingOf({ id: "o", kind: "window", wall: "front", x: null, y: null, width: null, height: null, up: null, ...fields } as Opening, shape);
  assert.deepEqual([opening({})?.x, opening({ x: 40 })?.x, opening({ x: -1 })?.x], [4.5, 9, 0]);
  assert.equal(opening({ kind: "portal" }), undefined);
  assert.equal(opening({ kind: "chimney" })?.wall, "");
  assert.equal(opening({ kind: "stairs" })?.wall, "");
});

test("a building turns clockwise around its middle", () => {
  close(onPlot(shape, [0, 0]), [-4.5, -3]);
  close(onPlot({ ...shape, turned: 90 }, [0, 0]), [3, -4.5]);
  const box = spanOf(corners({ ...shape, x: 10, turned: 90 }))!;
  close([box.x0, box.y0], [7, -4.5]);
});

test("only walls that face the viewer are drawn, from every corner", () => {
  const count = (wall: OpeningShape["wall"], turns: number, turned = 0) =>
    drawAlone({ ...building("", { turned }), openings: [window(wall)] }, turns).standing[0]!.strokes.length - drawAlone(building("", { turned }), turns).standing[0]!.strokes.length;
  const seen = (turns: number, turned = 0) => (["front", "right", "back", "left"] as const).filter((wall) => count(wall, turns, turned) > 0);
  assert.deepEqual(seen(0), ["front", "right"]);
  assert.deepEqual(seen(1), ["right", "back"]);
  assert.deepEqual(seen(2), ["back", "left"]);
  assert.deepEqual(seen(3), ["front", "left"]);
  assert.deepEqual(seen(0, 180), ["back", "left"]);
});

test("what's nearer is drawn over what's behind it", () => {
  assert.deepEqual(order(building("south", { y: 10 }), building("north")), ["north", "south"]);
  assert.deepEqual(order(building("east", { x: 12 }), building("west")), ["west", "east"]);
  // A shed in front of a long barn, though the barn's middle is nearer.
  const barn = building("barn", { length: 40, x: 20 });
  const shed = building("shed", { length: 2, width: 2, x: 2, y: 5 });
  assert.deepEqual(order(shed, barn), ["barn", "shed"]);
  assert.deepEqual(order(barn, shed), ["barn", "shed"]);
});

test("the drawing is of the buildings, and a large lake doesn't make them small", () => {
  const lake: GroundShape = { id: "lake", kind: "water", points: [[-500, 10], [500, 10], [500, 900], [-500, 900]], size: 1, name: "", place: null };
  const { frame } = drawMap({ buildings: [building("house")], ground: [lake] });
  assert.ok(frame.x1 - frame.x0 < 50 && frame.y1 - frame.y0 < 50);
  // By itself, the lake is what there is to see.
  const alone = drawMap({ buildings: [], ground: [lake] }).frame;
  assert.ok(alone.x1 - alone.x0 > 500);
  // And nothing at all is no reason to fail.
  assert.ok(Number.isFinite(drawMap({ buildings: [], ground: [] }).frame.x0));
});

test("every roof closes at its walls and its top", () => {
  assert.equal(roofAt(houseOf(shape), [4, 3]), 5.4);
  assert.equal(roofAt(houseOf(shape), [0, 0]), 3);
  assert.equal(roofAt(houseOf({ ...shape, roof: "hip" }), [0, 3]), 3);
  assert.equal(roofAt(houseOf({ ...shape, roof: "hip" }), [4.5, 3]), 5.4);
  assert.equal(roofAt(houseOf({ ...shape, roof: "lean-to" }), [4, 0]), 5.4);
  assert.equal(roofAt(houseOf({ ...shape, roof: "flat" }), [4, 3]), 3);
  for (const roof of ["gable", "hip", "lean-to", "flat"] as const) {
    for (const turned of [0, 33, 90, 200]) {
      for (const { points } of drawAlone({ ...building("", { roof, turned }), openings: [{ ...window(""), kind: "chimney" }] }).standing[0]!.strokes) assert.ok(points.flat().every(Number.isFinite), roof);
    }
  }
});

test("a new building gets a free spot next to the others", () => {
  assert.deepEqual([newShape({ buildings: [], ground: [] }).x, newShape({ buildings: [], ground: [] }).y], [0, 0]);
  const next = newShape({ buildings: [building("house")], ground: [] });
  assert.ok(spanOf(corners(next))!.x0 > 4.5);
});
