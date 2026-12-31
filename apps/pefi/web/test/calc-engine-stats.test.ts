// What a forecast reports, put together from chunks of futures: the mean, and quantiles from a sketch.
import assert from "node:assert/strict";
import { test } from "node:test";
import { paths } from "../src/calc/engine/paths.ts";
import { plan } from "../src/calc/engine/plan.ts";
import { Sfc32 } from "../src/calc/engine/random.ts";
import { insertAll, newSketch, quantilesOf } from "../src/calc/engine/sketch.ts";
import { Stats } from "../src/calc/engine/stats.ts";
import * as u from "../src/calc/uncertain.ts";
import type { Value } from "../src/calc/uncertain.ts";

// The shares asked for, and how far off the answer may be for each: by how much of all the samples too many or too few are
// below it. A bin of the sketch holds 1/257 = 0.4 % of them on average, and several times that when the first chunk's
// samples happen to lie far apart, which they do most at the ends. Over 30 seeds of each shape below, with 2, 4, 40 and
// 400 chunks, the worst was 0.59 % from the 10th to the 90th percentile (with 2 chunks: 0.45 % with 4, 0.29 % with 40 and
// more), 0.48 % from the 2.5th to the 97.5th, and 0.82 % beyond.
const SHARES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.975, 0.99, 0.995];
const allowed = (p: number) => (p >= 0.025 && p <= 0.975 ? 0.006 : 0.01);
const SIZE = 256;

/** One account reported on one day, given chunk by chunk. */
function fold(chunks: readonly Value[], shares: readonly number[] = SHARES, whole = false) {
  const stats = new Stats(plan({ start: 0, end: 1, interval: "*-*-*", accounts: [{ id: "a", snapshots: [] }], transfers: [] }, undefined), shares, whole);
  for (const chunk of chunks) stats.report(0, [chunk], paths(new Sfc32(1), chunk.kind === "empirical" ? chunk.samples.length : SIZE));
  const series = stats.results()[0]!;
  return { mean: series.mean[0]!, quantiles: series.quantiles.map((q) => q[0]!) };
}

function chunksOf(draw: (random: Sfc32) => number, count: number, seed = 1): u.Empirical[] {
  const random = new Sfc32(seed);
  return Array.from({ length: count }, () => u.empirical(Float64Array.from({ length: SIZE }, () => draw(random))));
}

const all = (chunks: readonly u.Empirical[]) => Float64Array.from(chunks.flatMap((c) => [...c.samples]));

const shapes: [string, (random: Sfc32) => number][] = [
  ["normal", (r) => 100_000 + 20_000 * r.normal()],
  ["lognormal, as a fund after 30 years", (r) => 100_000 * Math.exp(2.1 + 1.26 * r.normal())],
  ["uniform", (r) => r.float()],
  ["two humps", (r) => (r.float() < 0.3 ? -50 + r.normal() : 80 + 10 * r.normal())],
  ["mostly one number", (r) => (r.float() < 0.9 ? 1_000 : 1_000 + 500 * r.normal())],
  ["a heavy tail", (r) => 1 / (1 - r.float()) ** 1.5],
];

for (const [name, draw] of shapes) {
  test(`quantiles from a sketch are about the share asked for, and the mean is exact: ${name}`, () => {
    // 2, 4, 40 and 400 chunks: about 500, 1,000, 10,000 and 100,000 futures.
    for (const [count, seed] of [
      [2, 5],
      [4, 1],
      [40, 2],
      [40, 3],
      [400, 4],
    ] as const) {
      const chunks = chunksOf(draw, count, seed);
      const got = fold(chunks);
      const sorted = all(chunks).sort();
      // The mean is the samples added up one by one.
      let sum = 0;
      for (const chunk of chunks) for (const x of chunk.samples) sum += x;
      assert.equal(got.mean, sum / sorted.length);
      SHARES.forEach((p, i) => {
        const q = got.quantiles[i]!;
        // The share of all samples that are below the answer, and up to it: p should lie between them, or near.
        let below = 0;
        let upTo = 0;
        for (const x of sorted) {
          if (x < q) below++;
          if (x <= q) upTo++;
        }
        const off = p < below / sorted.length ? below / sorted.length - p : p > upTo / sorted.length ? p - upTo / sorted.length : 0;
        assert.ok(off <= allowed(p), `${count} chunks: the ${p} quantile is ${q}, which ${off} too many or too few of the samples are below`);
      });
    }
  });
}

test("with the first chunk only, the sketch's quantiles are the samples' own, as pefigo interpolates them", () => {
  const shares = [0, 0.001, 0.01, 0.1, 0.33, 0.5, 0.9, 0.999, 1];
  // Also with numbers that many of the samples are.
  for (const draw of [(r: Sfc32) => r.normal(), (r: Sfc32) => Math.round(3 * r.normal())]) {
    const [chunk] = chunksOf(draw, 1);
    const exact = u.quantiles(chunk!);
    const sketch = newSketch(Float64Array.from(chunk!.samples).sort());
    insertAll(sketch, chunk!.samples);
    const sketched = quantilesOf(sketch, SIZE);
    for (const p of shares) assert.equal(sketched(p), exact(p), `the ${p} quantile`);
    // And a forecast of one chunk doesn't go through a sketch at all.
    const alone = fold([chunk!], shares, true);
    shares.forEach((p, i) => assert.equal(alone.quantiles[i], exact(p)));
    assert.equal(alone.mean, u.mean(chunk!));
  }
});

test("every bin of a sketch has the samples between its edges, also those made on the way, and the ends are the smallest and the largest of all", () => {
  const draws = [(r: Sfc32) => r.normal(), (r: Sfc32) => Math.round(5 * r.normal()), (r: Sfc32) => 1 / (1 - r.float()) ** 1.5, (r: Sfc32) => Math.exp(3 * r.normal())];
  draws.forEach((draw, seed) => {
    const chunks = chunksOf(draw, 40, seed + 1);
    const sketch = newSketch(Float64Array.from(chunks[0]!.samples).sort());
    for (const chunk of chunks) insertAll(sketch, chunk.samples);
    const everything = all(chunks).sort();
    const { edges, start, end } = sketch;
    // Counted the slow way: a sample's bin is at the first edge that isn't below it, and of edges that are the sample's number, the last.
    const bins = new Array<number>(sketch.bins.length).fill(0);
    for (const x of everything) {
      let bin = start;
      while (bin < end && edges[bin]! < x) bin++;
      while (bin + 1 < end && edges[bin] === x && edges[bin + 1] === x) bin++;
      bins[bin]!++;
    }
    assert.deepEqual([...sketch.bins], bins);
    for (let i = start + 1; i < end; i++) assert.ok(edges[i - 1]! <= edges[i]!, "the edges are in order");
    assert.deepEqual([...sketch.smallest], [...everything.subarray(0, 16)]);
    assert.deepEqual([...sketch.largest], [...everything.subarray(-16)].reverse());
    // And the bin above every edge was split on the way. Not where the largest samples are all one number.
    if (seed !== 1) assert.ok(end > 24 + 256, `${end} edges`);
  });
});

test("a number that is the same in every chunk stays that number, and one chunk that differs spreads it", () => {
  const same = fold([u.fixed(7), u.fixed(7), u.fixed(7)]);
  assert.equal(same.mean, 7);
  assert.deepEqual(same.quantiles, SHARES.map(() => 7));

  // Equal samples: the mean is their sum over their number, which for 0.1 is not 0.1.
  const repeated: Value = { kind: "repeated", value: 0.1, count: SIZE };
  const tenth = fold([repeated, repeated]);
  let sum = 0;
  for (let i = 0; i < 2 * SIZE; i++) sum += 0.1;
  assert.equal(tenth.mean, sum / (2 * SIZE));
  assert.notEqual(tenth.mean, 0.1);

  // Fixed in two chunks, then samples: the fixed chunks count as that many equal samples.
  const [spread] = chunksOf((r) => 10 + r.float(), 1);
  const mixed = fold([u.fixed(7), u.fixed(7), spread!], [0, 0.5, 0.9, 1]);
  let total = 0;
  for (let i = 0; i < 2 * SIZE; i++) total += 7;
  for (const x of spread!.samples) total += x;
  assert.equal(mixed.mean, total / (3 * SIZE));
  assert.equal(mixed.quantiles[0], 7);
  assert.equal(mixed.quantiles[1], 7);
  assert.ok(mixed.quantiles[2]! > 10 && mixed.quantiles[2]! < 11);
  assert.equal(mixed.quantiles[3], Math.max(...spread!.samples));

  // The other way round the number has no bin of its own, and only the ends are sure.
  const turned = fold([spread!, u.fixed(7), { kind: "repeated", value: 7, count: SIZE }], [0, 1]);
  assert.equal(turned.quantiles[0], 7);
  assert.equal(turned.quantiles[1], Math.max(...spread!.samples));
});

test("chunks of other sizes, the smallest and the largest value, and values far outside the first chunk", () => {
  const random = new Sfc32(9);
  const first = u.empirical(Float64Array.from({ length: SIZE }, () => random.normal()));
  const small = u.empirical([-1e300, 1e300, 5, Infinity, -Infinity]);
  const got = fold([first, small], [0, 0.5, 1]);
  assert.equal(got.quantiles[0], -Infinity);
  assert.equal(got.quantiles[2], Infinity);
  assert.ok(Math.abs(got.quantiles[1]!) < 0.3);
  // Without quantiles asked for there is no sketch, only the mean.
  assert.deepEqual(fold(chunksOf((r) => r.normal(), 3), []).quantiles, []);
});
