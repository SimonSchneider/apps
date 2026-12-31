// The forecast's own random numbers: sfc32, and normal numbers by a ziggurat.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Random, Sfc32 } from "../src/calc/engine/random.ts";

const N = 2_000_000;

/** got is within `sigmas` standard errors of want. With 6, a correct generator fails once in 500 million tries. */
function close(got: number, want: number, error: number, what: string, sigmas = 6): void {
  assert.ok(Math.abs(got - want) <= sigmas * error, `${what}: ${got}, expected ${want} within ${sigmas * error}`);
}

/** The mean, and the 2nd to 4th moments around it, of n numbers. */
function moments(next: () => number, n: number) {
  let mean = 0;
  const xs = new Float64Array(n);
  for (let i = 0; i < n; i++) mean += xs[i] = next();
  mean /= n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (let i = 0; i < n; i++) {
    const d = xs[i]! - mean;
    m2 += d * d;
    m3 += d * d * d;
    m4 += d * d * d * d;
  }
  return { mean, variance: m2 / n, skew: m3 / n / (m2 / n) ** 1.5, kurtosis: m4 / n / (m2 / n) ** 2, xs };
}

test("the same seed gives the same numbers, on every device: these are written down", () => {
  const r = new Sfc32(42);
  assert.deepEqual([r.next(), r.next(), r.next(), r.next()], GOLDEN.next);
  assert.deepEqual([r.float(), r.float()], GOLDEN.float);
  assert.deepEqual([r.normal(), r.normal(), r.normal()], GOLDEN.normal);
  assert.deepEqual([r.below(10), r.below(1000), r.below(2 ** 31 - 1)], GOLDEN.below);
  // A draw beyond 3.65, which takes the tail's own way.
  const tail = new Sfc32(7);
  let far = 0;
  for (let i = 0; i < 100_000 && far === 0; i++) {
    const z = tail.normal();
    if (Math.abs(z) > 3.6541528853610088) far = z;
  }
  assert.equal(far, GOLDEN.far);
});

// Written down from a run. If they change, every forecast of every seed has changed.
const GOLDEN = {
  next: [2073249665, 1629812928, 203356241, 391095528],
  float: [0.862227144044881, 0.05153056759017782],
  normal: [0.28290486717839264, 1.5125277436153948, -0.3782915904141141],
  below: [0, 277, 269132962],
  far: -3.8489917421488227,
};

test("another seed, and another stream of one seed, give other numbers", () => {
  const first = (r: Random) => Array.from({ length: 4 }, () => r.float());
  const base = first(new Sfc32(1));
  assert.deepEqual(first(new Sfc32(1)), base);
  assert.deepEqual(first(new Sfc32(1, 0)), base);
  for (const other of [new Sfc32(2), new Sfc32(1, 1), new Sfc32(1 + 2 ** 32), new Sfc32(2 ** 32)]) assert.notDeepEqual(first(other), base);
});

test("uniform numbers: in [0, 1), with the mean 1/2 and the variance 1/12", () => {
  const r = new Sfc32(1);
  const m = moments(() => r.float(), N);
  assert.ok(m.xs.every((x) => x >= 0 && x < 1));
  // The standard errors of 2 million draws: of the mean sqrt(1/12/N) = 0.0002, of the variance sqrt(1/180/N) = 0.00005.
  close(m.mean, 0.5, Math.sqrt(1 / 12 / N), "mean");
  close(m.variance, 1 / 12, Math.sqrt(1 / 180 / N), "variance");
  close(m.skew, 0, Math.sqrt(6 / N), "skew");
  close(m.kurtosis, 1.8, Math.sqrt(24 / N), "kurtosis");
  // Each tenth of the range gets a tenth: chi-squared with 9 degrees of freedom is above 40 once in 100,000 tries.
  const counts = new Array<number>(10).fill(0);
  for (const x of m.xs) counts[Math.floor(x * 10)]!++;
  const chi = counts.reduce((sum, c) => sum + (c - N / 10) ** 2 / (N / 10), 0);
  assert.ok(chi < 40, `chi-squared ${chi}`);
});

test("normal numbers: mean 0, variance 1, no skew, kurtosis 3, and the right share in each tail", () => {
  const r = new Sfc32(2);
  const m = moments(() => r.normal(), N);
  // Standard errors for 2 million draws: mean 0.0007, variance 0.001, skew 0.0017, kurtosis 0.0035.
  close(m.mean, 0, Math.sqrt(1 / N), "mean");
  close(m.variance, 1, Math.sqrt(2 / N), "variance");
  close(m.skew, 0, Math.sqrt(6 / N), "skew");
  close(m.kurtosis, 3, Math.sqrt(24 / N), "kurtosis");
  // The share of draws beyond a bound, against the normal distribution's own. 3.7 and 4.5 are in the ziggurat's tail.
  const tails: [number, number][] = [
    [0.5, 0.6170750774519738],
    [1, 0.31731050786291415],
    [1.96, 0.04999579029644087],
    [3, 0.0026997960632601866],
    [3.7, 0.00021557139015614237],
    [4.5, 0.0000067953462536],
  ];
  for (const [bound, share] of tails) {
    let beyond = 0;
    let above = 0;
    for (const x of m.xs) {
      if (Math.abs(x) > bound) beyond++;
      if (x > bound) above++;
    }
    const error = Math.sqrt((share * (1 - share)) / N);
    close(beyond / N, share, error, `share beyond ${bound}`);
    // Both sides alike.
    close(above / N, share / 2, Math.sqrt(((share / 2) * (1 - share / 2)) / N), `share above ${bound}`);
  }
});

test("normal numbers follow the normal distribution all the way: the largest gap to it is a Kolmogorov-Smirnov one", () => {
  const r = new Sfc32(3);
  const n = 200_000;
  const xs = Float64Array.from({ length: n }, () => r.normal()).sort();
  let gap = 0;
  for (let i = 0; i < n; i++) {
    const p = normalBelow(xs[i]!);
    gap = Math.max(gap, Math.abs(p - i / n), Math.abs((i + 1) / n - p));
  }
  // sqrt(n) times the gap is above 2.2 once in 15,000 tries.
  assert.ok(Math.sqrt(n) * gap < 2.2, `gap ${gap}`);
});

/** The share of a standard normal distribution below x (Abramowitz and Stegun 7.1.26 would be too rough: this is the series and the continued fraction). */
function normalBelow(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  let erfc: number;
  if (z < 2.5) {
    // erf by its series.
    let term = z;
    let sum = z;
    for (let k = 1; k < 80; k++) {
      term *= (-z * z) / k;
      sum += term / (2 * k + 1);
    }
    erfc = 1 - (2 / Math.sqrt(Math.PI)) * sum;
  } else {
    // erfc by its continued fraction.
    let f = 0;
    for (let k = 60; k >= 1; k--) f = k / 2 / (z + f);
    erfc = Math.exp(-z * z) / Math.sqrt(Math.PI) / (z + f);
  }
  return x < 0 ? erfc / 2 : 1 - erfc / 2;
}

test("the test's own normal distribution is right", () => {
  assert.ok(Math.abs(normalBelow(0) - 0.5) < 1e-15);
  assert.ok(Math.abs(normalBelow(1) - 0.8413447460685429) < 1e-13);
  assert.ok(Math.abs(normalBelow(-1.96) - 0.024997895148220435) < 1e-13);
  assert.ok(Math.abs(normalBelow(3) - 0.9986501019683699) < 1e-13);
  assert.ok(Math.abs(normalBelow(-4.5) - 0.0000033976731247300535) < 1e-15);
});

test("a whole number below n: each as likely, also for an n that isn't a power of 2", () => {
  const r = new Sfc32(4);
  for (const n of [2, 3, 10, 256, 1000]) {
    const counts = new Array<number>(n).fill(0);
    const draws = 1_000_000;
    for (let i = 0; i < draws; i++) counts[r.below(n)]!++;
    const expected = draws / n;
    const chi = counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    // Chi-squared with n - 1 degrees of freedom: its mean is n - 1 and its standard deviation sqrt(2 (n - 1)).
    assert.ok(chi < n - 1 + 6 * Math.sqrt(2 * (n - 1)) + 10, `n ${n}: chi-squared ${chi}`);
  }
  const big = 2 ** 31 - 1;
  for (let i = 0; i < 1000; i++) {
    const x = r.below(big);
    assert.ok(Number.isInteger(x) && x >= 0 && x < big);
  }
});

test("two streams of a seed, and two numbers in a row, have nothing to do with each other", () => {
  const a = new Sfc32(5, 0);
  const b = new Sfc32(5, 1);
  const n = 1_000_000;
  let across = 0;
  let along = 0;
  let before = a.normal();
  for (let i = 0; i < n; i++) {
    const x = a.normal();
    across += x * b.normal();
    along += x * before;
    before = x;
  }
  // The correlation of independent numbers has the standard error 1 / sqrt(n).
  close(across / n, 0, 1 / Math.sqrt(n), "across streams");
  close(along / n, 0, 1 / Math.sqrt(n), "in a row");
});
