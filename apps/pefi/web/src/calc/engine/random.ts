/**
 * The forecast's random numbers. The generator is sfc32 (Chris Doty-Humphrey's
 * "small fast chaotic" generator, from PractRand): four 32-bit numbers of
 * state and only 32-bit operations, so the same seed gives the same numbers
 * on every device. Normal numbers come from a ziggurat of 256 layers
 * (Marsaglia and Tsang, with Doornik's separate bits for the layer and the
 * position), which is exact, not an approximation.
 */

import { expPortable, log } from "./gomath.ts";

/** What the engine asks of a generator. GoRand is one too. */
export interface Random {
  /** Uniform in [0, 1). */
  float(): number;
  /** Standard normal: mean 0, standard deviation 1. */
  normal(): number;
  /** A whole number in [0, n), each as likely. n is at most 2^31 - 1. */
  below(n: number): number;
}

const LAYERS = 256;
// Where the tail starts, and the area of each layer, for 256 layers.
const TAIL = 3.6541528853610088;
const AREA = 0.00492867323399;

/**
 * The normal curve's height at x, with its top at 1. Like the logarithm below
 * it is worked out by gomath's routines, not by Math's: those may differ in
 * the last digit between browsers, and a number drawn must not.
 */
function density(x: number): number {
  return expPortable(-0.5 * x * x);
}

// edge[i] is the right edge of layer i, wider towards the base. height[i] is the density at edge[i].
const edge = new Float64Array(LAYERS + 1);
const height = new Float64Array(LAYERS + 1);
{
  edge[0] = AREA / density(TAIL);
  edge[1] = TAIL;
  for (let i = 2; i < LAYERS; i++) edge[i] = Math.sqrt(-2 * log(AREA / edge[i - 1]! + density(edge[i - 1]!)));
  edge[LAYERS] = 0;
  for (let i = 0; i <= LAYERS; i++) height[i] = density(edge[i]!);
}

/** Murmur3's last step: spreads every bit of a 32-bit number over all of them. */
function mix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}

export class Sfc32 implements Random {
  private a: number;
  private b: number;
  private c: number;
  private d = 1;

  /** seed is a whole number up to 2^53. Each stream of a seed is a sequence of its own. */
  constructor(seed: number, stream = 0) {
    this.a = mix((seed >>> 0) ^ 0x9e3779b9);
    this.b = mix((Math.floor(seed / 4294967296) >>> 0) + this.a);
    this.c = mix((stream >>> 0) + this.b);
    for (let i = 0; i < 15; i++) this.next();
  }

  /** 32 random bits, as a signed number. */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    // Every number of the state stays a 32-bit one all the way: anything else is several times slower.
    this.c = (((this.c << 21) | (this.c >>> 11)) + t) | 0;
    return t;
  }

  float(): number {
    // 53 bits: 21 and 32.
    return ((this.next() >>> 11) * 4294967296 + (this.next() >>> 0)) / 9007199254740992;
  }

  below(n: number): number {
    if (n > 2097152) {
      // The numbers above the last whole multiple of n would favour the small ones.
      const limit = 4294967296 - (4294967296 % n);
      let x = this.next() >>> 0;
      while (x >= limit) x = this.next() >>> 0;
      return x % n;
    }
    // Lemire's way, without a division: 32 bits times n is a number below n in its upper half, each as likely
    // once the few lowest values of the lower half are drawn again. Up to 2^21 the product is exact.
    let product = (this.next() >>> 0) * n;
    let upper = (product / 4294967296) | 0;
    let lower = product - upper * 4294967296;
    if (lower < n) {
      const few = 4294967296 % n;
      while (lower < few) {
        product = (this.next() >>> 0) * n;
        upper = (product / 4294967296) | 0;
        lower = product - upper * 4294967296;
      }
    }
    return upper;
  }

  normal(): number {
    for (;;) {
      const bits = this.next();
      const layer = bits & 0xff;
      const u = ((bits >>> 11) * 4294967296 + (this.next() >>> 0)) / 9007199254740992;
      const x = u * edge[layer]!;
      // Inside the layer's rectangle under the curve: nearly always.
      if (x < edge[layer + 1]!) return bits & 0x100 ? -x : x;
      if (layer === 0) {
        // Beyond the base strip: Marsaglia's tail.
        let t: number;
        let y: number;
        do {
          t = -log(1 - this.float()) / TAIL;
          y = -log(1 - this.float());
        } while (y + y < t * t);
        return bits & 0x100 ? -(TAIL + t) : TAIL + t;
      }
      // The corner of the layer that the curve cuts through.
      if (height[layer]! + this.float() * (height[layer + 1]! - height[layer]!) < density(x)) return bits & 0x100 ? -x : x;
    }
  }
}
