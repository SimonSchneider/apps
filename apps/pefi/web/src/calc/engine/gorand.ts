/**
 * Go's math/rand (version 1) as rand.New(rand.NewSource(seed)) gives it: the
 * same numbers in the same order. pefigo takes the mean of a mapped value from
 * 100 samples of the generator seeded with 42, so those numbers are part of
 * what it answers. It also lets a forecast be replayed against pefigo's with
 * the same seed.
 *
 * It is slow next to random.ts: the forecast doesn't use it.
 */
import { COOKED, FN, KN, RN, WN } from "./gorand-tables.ts";
import { exp, log } from "./gomath.ts";
import type { Random } from "./random.ts";

const LEN = 607;
const TAP = 273;
const INT32_MAX = 2147483647;

// rngCooked, as the high and the low half of each number.
const cookedHigh = new Uint32Array(LEN);
const cookedLow = new Uint32Array(LEN);
for (let i = 0; i < LEN; i++) {
  cookedHigh[i] = parseInt(COOKED.slice(i * 16, i * 16 + 8), 16);
  cookedLow[i] = parseInt(COOKED.slice(i * 16 + 8, i * 16 + 16), 16);
}

/** x[n+1] = 48271 * x[n] mod (2^31 - 1), which seeds the generator. */
function seedrand(x: number): number {
  const hi = Math.trunc(x / 44488);
  const lo = x % 44488;
  x = 48271 * lo - 3399 * hi;
  return x < 0 ? x + INT32_MAX : x;
}

/** An additive lagged Fibonacci generator of 64-bit numbers, kept as two halves. */
export class GoRand implements Random {
  private tap = 0;
  private feed = LEN - TAP;
  private readonly high = new Uint32Array(LEN);
  private readonly low = new Uint32Array(LEN);
  // The last number drawn, without its top bit: 31 and 32 bits.
  private hi31 = 0;
  private lo32 = 0;

  /** seed is a whole number, as Go's int64. */
  constructor(seed: number) {
    seed = seed % INT32_MAX;
    if (seed < 0) seed += INT32_MAX;
    if (seed === 0) seed = 89482311;
    let x = seed;
    for (let i = -20; i < LEN; i++) {
      x = seedrand(x);
      if (i >= 0) {
        // x << 40, the next << 20, and the one after, of which 64 bits are kept.
        let high = x << 8;
        x = seedrand(x);
        high ^= x >>> 12;
        let low = x << 20;
        x = seedrand(x);
        low ^= x;
        this.high[i] = high ^ cookedHigh[i]!;
        this.low[i] = low ^ cookedLow[i]!;
      }
    }
  }

  /** Int63, left in hi31 and lo32. */
  private next(): void {
    if (--this.tap < 0) this.tap += LEN;
    if (--this.feed < 0) this.feed += LEN;
    const low = (this.low[this.feed]! + this.low[this.tap]!) >>> 0;
    const carry = low < this.low[this.tap]! ? 1 : 0;
    const high = (this.high[this.feed]! + this.high[this.tap]! + carry) >>> 0;
    this.low[this.feed] = low;
    this.high[this.feed] = high;
    this.hi31 = high & 0x7fffffff;
    this.lo32 = low;
  }

  /** Uint32 as an int32: the top 32 of the 63 bits. */
  private int32(): number {
    this.next();
    return (this.hi31 << 1) | (this.lo32 >>> 31);
  }

  /** Float64: the 63 bits over 2^63, drawn again in the one case that rounds to 1. */
  float(): number {
    for (;;) {
      this.next();
      const f = (this.hi31 * 4294967296 + this.lo32) / 9223372036854775808;
      if (f !== 1) return f;
    }
  }

  /** Intn, for n up to 2^31 - 1. */
  below(n: number): number {
    if ((n & (n - 1)) === 0) {
      this.next();
      return this.hi31 & (n - 1);
    }
    const max = INT32_MAX - (2147483648 % n);
    do this.next();
    while (this.hi31 > max);
    return this.hi31 % n;
  }

  /** NormFloat64: Marsaglia and Tsang's ziggurat. */
  normal(): number {
    for (;;) {
      const j = this.int32();
      const i = j & 0x7f;
      let x = j * WN[i]!;
      if (Math.abs(j) < KN[i]!) return x;
      if (i === 0) {
        // The tail, beyond the base strip.
        for (;;) {
          x = -log(this.float()) * (1 / RN);
          const y = -log(this.float());
          if (y + y >= x * x) break;
        }
        return j > 0 ? RN + x : -RN - x;
      }
      if (Math.fround(FN[i]! + Math.fround(Math.fround(this.float()) * Math.fround(FN[i - 1]! - FN[i]!))) < Math.fround(exp(-0.5 * x * x))) return x;
    }
  }
}
