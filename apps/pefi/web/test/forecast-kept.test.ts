// What is kept of finished forecasts on a device, and that it is bounded.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BYTES, type Finished, Kept, PLACES, bytesOf } from "../src/forecast/kept.ts";
import { madeSaved, points, setup } from "./forecast-fake.ts";

const finished = (value: number, days = 2): Finished => ({
  setup,
  points: { ...points(2000), days: Array.from({ length: days }, (_, i) => i), series: [{ id: "type", mean: new Float64Array(days).fill(value), quantiles: [] }] },
  missing: [],
  tookMs: 100,
  at: 5,
});

test("what was written is read back as it was, numbers and all", async () => {
  const saved = madeSaved();
  const kept = new Kept(saved);
  await kept.write("a", finished(1));
  const read = await new Kept(saved).read("a");
  assert.deepEqual(read, finished(1));
  assert.ok(read!.points.series[0]!.mean instanceof Float64Array);
  assert.equal(await kept.read("b"), undefined);
});

test("a forecast is written over when its key is written again", async () => {
  const saved = madeSaved();
  const kept = new Kept(saved);
  await kept.write("a", finished(1));
  await kept.write("a", finished(2));
  assert.equal((await kept.read("a"))!.points.series[0]!.mean[0], 2);
  assert.equal(saved.values.size, 2, "the list and one place");
});

test("no more than so many are kept: the one that wasn't asked for the longest goes", async () => {
  const saved = madeSaved();
  let now = 0;
  const kept = new Kept(saved, () => ++now);
  for (let i = 0; i < PLACES; i++) await kept.write(`k${i}`, finished(i));
  // The first is asked for, so the second is the one that goes.
  assert.ok(await kept.read("k0"));
  await kept.write("new", finished(99));
  assert.ok(await kept.read("k0"));
  assert.equal(await kept.read("k1"), undefined);
  assert.ok(await kept.read("k2"));
  assert.ok(await kept.read("new"));
  assert.equal(saved.values.size, PLACES + 1, "nothing is left behind under another name");
});

test("no more than so many bytes are kept, and one that is too large alone isn't", async () => {
  const saved = madeSaved();
  let now = 0;
  const kept = new Kept(saved, () => ++now);
  // The days and their means: a third of what may be kept.
  const third = Math.floor(BYTES / 8 / 6);
  assert.ok(bytesOf(finished(0, third)) > BYTES / 3.1 && bytesOf(finished(0, third)) < BYTES / 2.5);
  await kept.write("a", finished(1, third));
  await kept.write("b", finished(2, third));
  assert.ok(await kept.read("a"));
  // There is room for two of them. The third takes the place of the one asked for the longest ago, which is b.
  await kept.write("c", finished(3, third));
  assert.equal(await kept.read("b"), undefined);
  assert.ok(await kept.read("a"));
  assert.ok(await kept.read("c"));
  assert.equal(saved.values.get("forecast-1"), null, "its numbers are gone too");
  await kept.write("huge", finished(4, BYTES / 8 / 2));
  assert.equal(await kept.read("huge"), undefined);
});

test("a place that another tab wrote over isn't taken for what the list says", async () => {
  const saved = madeSaved();
  const kept = new Kept(saved);
  await kept.write("a", finished(1));
  saved.values.set("forecast-0", { key: "other", finished: finished(2) });
  assert.equal(await kept.read("a"), undefined);
});
