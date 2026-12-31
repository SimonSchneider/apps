import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as u from "../src/calc/uncertain.ts";
import type { Value } from "../src/calc/uncertain.ts";

// The reference writes what JSON can't hold as text.
type Num = number | "NaN" | "Infinity" | "-Infinity";
const num = (n: Num): number => (typeof n === "number" ? n : Number(n));
const nums = (ns: Num[]): number[] => ns.map(num);

interface Section<T> {
  about: string;
  vectors: T[];
}

const vectors = JSON.parse(readFileSync(new URL("../../testdata/reference/vectors/uncertain_values.json", import.meta.url), "utf8")) as {
  decode: Section<{ in: string; distribution?: string; params?: Num[]; encoded?: string; simple?: string; mean?: Num; fixed?: boolean; zero?: boolean; error?: string }>;
  encode: Section<{ distribution: string; params: Num[] | null; encoded: string; simple: string; back?: Num[]; error?: string }>;
  mapped_mean: Section<{ value: Num; mapped_mean: Num; same: boolean }>;
  empirical_mean: Section<{ samples: Num[]; mean: Num }>;
  fixed_arithmetic: Section<{ op: "add" | "sub" | "mul" | "div" | "pow"; a: Num; b: Num; result?: Num; panic?: string }>;
  quantiles: Section<{ distribution: string; params: Num[]; p: number[]; quantiles: Num[] }>;
};

function params(v: Value): number[] {
  switch (v.kind) {
    case "fixed":
      return [v.value];
    case "uniform":
      return [v.min, v.max];
    case "normal":
      return [v.mean, v.stddev];
    default:
      return [];
  }
}

function make(distribution: string, p: number[]): Value | undefined {
  switch (distribution) {
    case "fixed":
      return u.fixed(p[0]!);
    case "uniform":
      return u.uniform(p[0]!, p[1]!);
    case "normal":
      return u.normal(p[0]!, p[1]!);
    case "empirical":
      return u.empirical(p.length > 0 ? p : [1, 2]);
    case "mapped":
      return u.mapped([], () => 1);
    default:
      return undefined;
  }
}

test("a stored value is read as pefigo reads it", () => {
  for (const v of vectors.decode.vectors) {
    if (v.error !== undefined) {
      assert.throws(() => u.decode(v.in), { message: v.error }, v.in);
      continue;
    }
    const value = u.decode(v.in);
    assert.equal(value.kind, v.distribution, v.in);
    assert.deepEqual(params(value), nums(v.params!), v.in);
    assert.equal(u.encode(value), v.encoded, v.in);
    assert.equal(u.simpleEncode(value), v.simple, v.in);
    assert.deepEqual(u.mean(value), num(v.mean!), v.in);
    assert.equal(u.isFixed(value), v.fixed, v.in);
    assert.equal(u.isZero(value), v.zero, v.in);
  }
});

test("a value is stored as pefigo stores it, in full and without an exponent", () => {
  for (const v of vectors.encode.vectors) {
    const value = make(v.distribution, nums(v.params ?? []));
    assert.equal(u.simpleEncode(value), v.simple, v.encoded);
    if (v.error !== undefined) {
      assert.throws(() => u.encode(value), { message: v.error });
      continue;
    }
    assert.equal(u.encode(value), v.encoded);
    assert.deepEqual(params(u.decode(v.encoded)), nums(v.back!), v.encoded);
  }
});

test("the mean of a mapped value is 100 samples added up", () => {
  for (const v of vectors.mapped_mean.vectors) {
    const value = num(v.value);
    for (const mapped of [u.mapped([], () => value), u.mapped([u.fixed(value)], (s) => s.sample(u.fixed(value)))]) {
      assert.equal(u.mean(mapped), num(v.mapped_mean), String(value));
      assert.equal(u.mean(mapped) === value, v.same, String(value));
    }
  }
});

test("the mean of an empirical value is its samples added up in order", () => {
  vectors.empirical_mean.vectors.forEach((v, i) => {
    const samples = nums(v.samples);
    if (i < 8) {
      assert.equal(u.mean(u.empirical(samples)), num(v.mean), `${i}`);
      return;
    }
    // [x, n] is x repeated n times.
    const [x, n] = samples as [number, number];
    assert.equal(u.mean(u.empirical(new Array<number>(n).fill(x))), num(v.mean), `${x} × ${n}`);
    assert.equal(u.mean({ kind: "repeated", value: x, count: n }), num(v.mean), `${x} × ${n}, repeated`);
  });
});

test("arithmetic on two fixed values is a fixed value, by Go's float64 and math.Pow", () => {
  const config = u.goConfig(0, 100);
  for (const v of vectors.fixed_arithmetic.vectors) {
    const run = () => u[v.op](config, u.fixed(num(v.a)), u.fixed(num(v.b)));
    const what = `${v.op} ${v.a} ${v.b}`;
    if (v.panic !== undefined) {
      assert.throws(run, { message: v.panic.replace(/^panic: /, "") }, what);
      continue;
    }
    const result = run();
    assert.equal(result.kind, "fixed", what);
    assert.equal(u.mean(result), num(v.result!), what);
  }
});

test("quantiles are pefigo's, the normal ones by Go's Erfinv", () => {
  for (const v of vectors.quantiles.vectors) {
    const q = u.quantiles(make(v.distribution, nums(v.params))!);
    assert.deepEqual(v.p.map(q), nums(v.quantiles), `${v.distribution} ${v.params}`);
  }
});

// pkg/uncertain/value_test.go

test("TestDecode", () => {
  for (const [encoded, want] of [
    ["fixed(1)", 1],
    ["fixed(1.5)", 1.5],
    ["fixed(-1.5)", -1.5],
  ] as const) {
    assert.deepEqual(u.decode(encoded), u.fixed(want));
  }
});

test("TestPowNegativeBaseNonIntegerExponentPanics", () => {
  const config = u.goConfig(42, 1);
  assert.throws(() => u.pow(config, u.fixed(-2), u.fixed(0.5)));
});

test("TestMappedMean", () => {
  const base = u.fixed(100);
  const got = u.mean(u.mapped([base], (s) => s.sample(base) * 2));
  assert.ok(Math.abs(got - 200) <= 0.01, `${got}`);
});

test("TestMappedMeanWithUncertain", () => {
  const base = u.uniform(90, 110);
  const got = u.mean(u.mapped([base], (s) => s.sample(base) * 2));
  assert.ok(Math.abs(got - 200) <= 5, `${got}`);
});

test("the mean of a mapped value of uncertain values is pefigo's: 100 samples from Go's generator seeded with 42", () => {
  // The expected numbers are what pefigo's own Mean gave for these.
  const base = u.uniform(90, 110);
  const pay = u.normal(100000, 15000);
  assert.equal(u.mean(u.mapped([base], (s) => s.sample(base) * 2)), 200.87561202968317);
  assert.equal(u.mean(u.mapped([pay], (s) => s.sample(pay))), 100491.75683392119);
  assert.equal(u.mean(u.mapped([pay, base], (s) => s.sample(pay) / s.sample(base))), 1013.7432293040704);
});
