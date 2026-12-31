// The colors to choose from are the charts' own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SLOTS, paint } from "../src/ui/charts/colors.ts";
import { ringArcs } from "../src/ui/charts/ring.ts";
import { COLOR_NAMES, PALETTE, automaticOf, paintOf, readColor } from "../src/ui/fields/palette.ts";

test("the palette is the charts' colors in light mode, in their order", () => {
  const css = readFileSync(new URL("../src/ui/charts/charts.css", import.meta.url), "utf8");
  const light = [...css.matchAll(/--chart-(\d): light-dark\((#[0-9a-f]{6}),/g)].map((m) => m[2]);
  assert.equal(light.length, SLOTS);
  assert.deepEqual([...PALETTE], light);
  assert.equal(COLOR_NAMES.length, SLOTS);
});

test("a color is stored as # and six digits in lower case", () => {
  assert.equal(readColor("#257DE0"), "#257de0");
  assert.equal(readColor(" #abc "), "#aabbcc");
  assert.equal(readColor(""), "");
  assert.throws(() => readColor("red"), /six digits/);
  assert.throws(() => readColor("#12345"), /six digits/);
});

test("a type, a category or a Special Date has the color chosen for it, or the one of its place among all of its kind", () => {
  const all = [
    { id: "a", color: "" },
    { id: "b", color: "#112233" },
    { id: "c", color: "" },
  ];
  assert.deepEqual(paintOf(all, all[0]!), paint(0));
  assert.deepEqual(paintOf(all, all[1]!), { color: "#112233", own: true, second: false });
  assert.deepEqual(paintOf(all, all[2]!), paint(2));
  // By its id, so a copy of the row with other fields has the same.
  assert.deepEqual(paintOf(all, { id: "c", color: "" }), paint(2));
  // What "Automatic" shows is the color without the chosen one, and for one that isn't made yet the next place.
  assert.equal(automaticOf(all, all[1]!), "var(--chart-2)");
  assert.equal(automaticOf(all), "var(--chart-4)");
  assert.deepEqual(paintOf(all, { id: "new", color: "" }), paint(3));
  // A stored text that isn't a color counts as none.
  assert.deepEqual(paintOf(all, { id: "c", color: "red" }), paint(2));
  // The ninth is the first again, told apart by its pattern.
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, color: "" }));
  assert.deepEqual(paintOf(many, many[8]!), { color: "var(--chart-1)", own: false, second: true });
});

test("a ring draws a part in the paint it is given, wherever the part is in the ring", () => {
  const all = [
    { id: "a", color: "" },
    { id: "b", color: "" },
    { id: "c", color: "#112233" },
  ];
  // The first type holds nothing above zero, so it has no arc: the others keep the colors of their dots in a list.
  const parts = all.slice(1).map((type) => ({ id: type.id, name: type.id, value: 50, paint: paintOf(all, type) }));
  assert.deepEqual(ringArcs(parts).arcs.map((arc) => arc.paint), [paint(1), paint(2, "#112233")]);
  // Without one, a part has the color of its place among the parts, as before.
  assert.deepEqual(ringArcs([{ id: "x", name: "x", value: 1 }, { id: "y", name: "y", value: 1, color: "#445566" }]).arcs.map((arc) => arc.paint), [paint(0), paint(1, "#445566")]);
});
