import assert from "node:assert/strict";
import { test } from "node:test";
import { byName, mayHold, parentOf, placesIn, unplaced, wayTo, withAllInside, type Place, type Thing } from "../src/places.ts";

const place = (id: string, inside: string | null = null, name = id): Place => ({ id, scope: "p", name, inside, kind: "", note: "", createdAt: 0 }) as Place;
const thing = (id: string, at: string | null): Thing => ({ id, scope: "p", name: id, place: at }) as Thing;
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

const house = place("house");
const hall = place("hall", "house");
const cupboard = place("cupboard", "hall");
const barn = place("barn");
const all = [house, hall, cupboard, barn];

test("places are in places, however deep", () => {
  assert.deepEqual(ids(placesIn(all, null)), ["house", "barn"]);
  assert.deepEqual(ids(placesIn(all, "house")), ["hall"]);
  assert.deepEqual(ids(withAllInside(all, house)), ["house", "hall", "cupboard"]);
  assert.deepEqual(ids(wayTo(all, cupboard)), ["house", "hall"]);
  assert.deepEqual(ids(wayTo(all, house)), []);
});

test("a place whose place is gone is in none", () => {
  const shed = place("shed", "deleted");
  assert.equal(parentOf([shed], shed), undefined);
  assert.deepEqual(ids(placesIn([house, shed], null)), ["house", "shed"]);
});

test("places that two people put in each other both stay in reach", () => {
  const a = place("a", "b");
  const b = place("b", "a");
  const c = place("c", "a");
  assert.deepEqual(ids(placesIn([a, b, c], null)), ["a", "b"]);
  assert.deepEqual(ids(wayTo([a, b, c], c)), ["a"]);
  assert.deepEqual(ids(withAllInside([a, b, c], a)), ["a", "c"]);
});

test("a place can move anywhere but into itself", () => {
  assert.deepEqual(ids(mayHold(all, hall)), ["house", "barn"]);
  assert.deepEqual(ids(mayHold(all, barn)), ["house", "hall", "cupboard"]);
});

test("things without a place that's there are found", () => {
  assert.deepEqual(ids(unplaced(all, [thing("pump", "hall"), thing("mower", null), thing("saw", "deleted")])), ["mower", "saw"]);
});

test("names are in the order of the language, with numbers as numbers", () => {
  const names = (language: string, ...given: string[]) => byName(given.map((name, i) => ({ id: String(i), name })), language).map((r) => r.name);
  assert.deepEqual(names("sv", "Övre hallen", "Ateljén", "Ängen", "Zinkrummet"), ["Ateljén", "Zinkrummet", "Ängen", "Övre hallen"]);
  assert.deepEqual(names("en", "Room 10", "Room 2", "room 1"), ["room 1", "Room 2", "Room 10"]);
});
