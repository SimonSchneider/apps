// Go's way with numbers, where the recorded vectors don't reach. Every answer here is what Go 1.27 gave.
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatFixed, formatFloat, max, min, parseFloat64, parseInt64, round, toInt64, trimSpace, wrapInt64 } from "../src/calc/gonum.ts";

test("a number is read as Go's ParseFloat reads it", () => {
  const read: [string, number | null][] = [
    ["1_000", 1000],
    ["1e1_0", 1e10],
    ["00_1", 1],
    ["0x_1p0", 1],
    ["1__0", null],
    ["_1", null],
    ["1_", null],
    ["1_.5", null],
    ["1._5", null],
    ["1e_5", null],
    ["1e5_", null],
    ["0x10p0", 16],
    ["0x1p-2", 0.25],
    ["0X1.8P1", 3],
    ["0x10", null],
    ["0x", null],
    ["0xp1", null],
    ["0x.p1", null],
    ["0x1p", null],
    ["0x1.fffffffffffff7p1023", Number.MAX_VALUE],
    ["0x1.fffffffffffff8p1023", null],
    ["0x0.0000000000001p-1022", 5e-324],
    ["0x1p-1075", 0],
    ["0x1.000001p-1075", 5e-324],
    ["+.5e-3", 0.0005],
    ["5.", 5],
    [".", null],
    ["1e", null],
    ["1e+", null],
    ["", null],
    [" 1", null],
    ["1 ", null],
    ["１２", null],
    ["+inf", Infinity],
    ["-iNf", -Infinity],
    ["INFINITY", Infinity],
    ["infi", null],
    ["nan", NaN],
    ["+nan", null],
    ["1e400", null],
    ["1e99999999", null],
    ["0e99999999", 0],
    ["1e-99999", 0],
    ["-0", -0],
    // Halfway between two numbers goes to the even one, however many digits say so.
    ["9007199254740993", 9007199254740992],
    ["9007199254740993.0000000000000000000000000000000000000001", 9007199254740994],
  ];
  for (const [text, want] of read) {
    const got = parseFloat64(text);
    assert.ok(want === null ? got === null : got !== null && Object.is(got, want), `${JSON.stringify(text)}: got ${got}, want ${want}`);
  }
});

test("a number is written in full, without an exponent", () => {
  assert.equal(formatFloat(0.1), "0.1");
  assert.equal(formatFloat(-0), "-0");
  assert.equal(formatFloat(1e21), "1000000000000000000000");
  assert.equal(formatFloat(1e23), "100000000000000000000000");
  assert.equal(formatFloat(1.5e-7), "0.00000015");
  assert.equal(formatFloat(5e-324), `0.${"0".repeat(323)}5`);
  assert.equal(formatFloat(123456789.125), "123456789.125");
  assert.equal(formatFloat(NaN), "NaN");
  assert.equal(formatFloat(Infinity), "+Inf");
  assert.equal(formatFloat(-Infinity), "-Inf");
});

test("a number with a set number of decimals is rounded from its exact value, a half to even", () => {
  assert.equal(formatFixed(1 / 2048, 10), "0.0004882812");
  assert.equal(formatFixed(3 / 2048, 10), "0.0014648438");
  assert.equal(formatFixed(-1 / 2048, 10), "-0.0004882812");
  assert.equal(formatFixed(0.5, 0), "0");
  assert.equal(formatFixed(1.5, 0), "2");
  assert.equal(formatFixed(2.5, 0), "2");
  assert.equal(formatFixed(0.1, 20), "0.10000000000000000555");
  assert.equal(formatFixed(1e23, 0), "99999999999999991611392");
  assert.equal(formatFixed(5e-324, 10), "0.0000000000");
  assert.equal(formatFixed(-0, 2), "-0.00");
  assert.equal(formatFixed(NaN, 2), "NaN");
  assert.equal(formatFixed(-Infinity, 2), "-Inf");
});

test("rounding takes a half away from zero", () => {
  const rounded: [number, number][] = [
    [0.5, 1],
    [-0.5, -1],
    [2.5, 3],
    [-2.5, -3],
    [0.49999999999999994, 0],
    [-0.4, -0],
    [-0, -0],
    [4503599627370497, 4503599627370497],
  ];
  for (const [x, want] of rounded) assert.ok(Object.is(round(x), want), `${x}`);
  assert.ok(Number.isNaN(round(NaN)));
});

test("the smaller and the larger of two are Go's", () => {
  assert.equal(min(NaN, -Infinity), -Infinity);
  assert.ok(Number.isNaN(min(NaN, 1)));
  assert.ok(Object.is(min(0, -0), -0));
  assert.equal(max(Infinity, NaN), Infinity);
  assert.ok(Number.isNaN(max(1, NaN)));
  assert.ok(Object.is(max(-0, 0), 0));
});

test("whole numbers have 64 bits", () => {
  assert.equal(parseInt64("9223372036854775807"), 9223372036854775807n);
  assert.equal(parseInt64("9223372036854775808"), null);
  assert.equal(parseInt64("-9223372036854775808"), -9223372036854775808n);
  assert.equal(parseInt64("+7"), 7n);
  assert.equal(parseInt64("1_000"), null);
  assert.equal(parseInt64(""), null);
  assert.equal(parseInt64("-"), null);
  assert.equal(wrapInt64(9223372036854775807n + 1n), -9223372036854775808n);
  assert.equal(toInt64(-2.9), -2n);
  // What doesn't fit is the smallest there is.
  for (const x of [NaN, Infinity, -Infinity, 1e300, 9223372036854775807]) assert.equal(toInt64(x), -9223372036854775808n);
});

test("spaces at the ends are Go's: U+0085 is one, U+FEFF is not", () => {
  assert.equal(trimSpace(" \t\n\u00a0\u0085\u2003x y\u3000\r"), "x y");
  assert.equal(trimSpace("\ufeffx"), "\ufeffx");
  assert.equal(trimSpace(" \u2028 "), "");
});
