/**
 * A value that may be uncertain, as pefigo's pkg/uncertain has it. Stored
 * values are fixed(x), uniform(min,max) or normal(mean,stddev). While a
 * forecast runs, a value can also be a list of samples, or a function of
 * other values' samples ("mapped"): a gross salary's net pay, a bill by the
 * year or in another currency, a transfer capped by an upper limit.
 */
import { GoRand } from "./engine/gorand.ts";
import { erfinv, expPortable, exp as goExp, pow as goPow } from "./engine/gomath.ts";
import type { Random } from "./engine/random.ts";
import { formatFixed, formatFloat, parseFloat64 } from "./gonum.ts";

export interface Fixed {
  readonly kind: "fixed";
  readonly value: number;
}

export interface Uniform {
  readonly kind: "uniform";
  readonly min: number;
  readonly max: number;
}

export interface Normal {
  readonly kind: "normal";
  readonly mean: number;
  readonly stddev: number;
}

/** A list of samples: what arithmetic with an uncertain value gives. */
export interface Empirical {
  readonly kind: "empirical";
  readonly samples: Float64Array;
}

/**
 * An empirical value whose samples are all the same number, kept as that
 * number and how many there are. It is what a fixed value becomes when it
 * meets a mapped one, and its mean is still the samples added up one by one.
 */
export interface Repeated {
  readonly kind: "repeated";
  readonly value: number;
  readonly count: number;
}

/**
 * A function that gives a sample. sample must depend on nothing but the
 * samples it draws of its sources, so that with only fixed sources it always
 * gives the same number.
 */
export interface Mapped {
  readonly kind: "mapped";
  readonly sources: readonly Value[];
  readonly sample: (sampler: Sampler) => number;
}

export type Value = Fixed | Uniform | Normal | Empirical | Repeated | Mapped;

/** Draws samples of values. */
export interface Sampler {
  sample(v: Value): number;
  /** For a mapped value that draws random numbers of its own. */
  readonly random: Random;
  /**
   * Whether every result must be pefigo's to the last bit. Then e to a power
   * is worked out as pefigo's processor does, which is slow here. It is, for
   * a number that is the same in every sample.
   */
  readonly exact: boolean;
}

/**
 * What arithmetic with uncertain values needs: how many samples a result has
 * and where they come from. pefigo draws every sample of an empirical value
 * at random (redraw). pefi's forecast follows each sample as one future, and
 * takes sample number `path` of every empirical value.
 */
export interface Config extends Sampler {
  readonly samples: number;
  /** The number of the sample being worked out. Set by the arithmetic. */
  path: number;
  /** Keeps every sample of a result, also when they are all the same, so that the random numbers are used exactly as pefigo uses them. */
  readonly literal?: boolean;
  /** Whether sample takes sample number `path` of a list of samples and draws nothing for it. Then arithmetic on lists is done on the whole lists at once. */
  readonly paired?: boolean;
  /** Whether sample picks one of a list's samples with random.below, and draws nothing else for a list or a number. Then arithmetic on lists is done without a call for every sample. */
  readonly picked?: boolean;
}

export function fixed(value: number): Fixed {
  return { kind: "fixed", value };
}

export function uniform(min: number, max: number): Uniform {
  return { kind: "uniform", min, max };
}

export function normal(mean: number, stddev: number): Normal {
  return { kind: "normal", mean, stddev };
}

export function empirical(samples: ArrayLike<number>): Empirical {
  return { kind: "empirical", samples: Float64Array.from(samples) };
}

/** A value whose samples sample works out from samples of sources. */
export function mapped(sources: readonly Value[], sample: (sampler: Sampler) => number): Mapped {
  return { kind: "mapped", sources, sample };
}

/** pefigo's Valid: a uniform value needs min below max, a normal one a positive stddev. No value at all isn't valid. */
export function valid(v: Value | undefined): boolean {
  switch (v?.kind) {
    case "fixed":
    case "mapped":
      return true;
    case "uniform":
      return v.min < v.max;
    case "normal":
      return v.stddev > 0;
    case "empirical":
      return v.samples.length > 0;
    case "repeated":
      return v.count > 0;
    default:
      return false;
  }
}

export function isFixed(v: Value): v is Fixed {
  return v.kind === "fixed";
}

/** pefigo's Zero: no value at all, or a fixed 0. */
export function isZero(v: Value | undefined): boolean {
  return v === undefined || (v.kind === "fixed" && v.value === 0);
}

/** The number a value always is, or undefined when its samples can differ. */
export function constant(v: Value): number | undefined {
  if (v.kind === "fixed" || v.kind === "repeated") return v.value;
  if (v.kind === "mapped" && v.sources.every((s) => constant(s) !== undefined)) return v.sample(constants);
  return undefined;
}

const constants: Sampler = {
  exact: true,
  sample(v) {
    return constant(v)!;
  },
  get random(): Random {
    throw new Error("a mapped value that draws random numbers is not constant");
  },
};

/**
 * pefigo's way of drawing samples (uncertain.Config): every sample of an
 * empirical value is one of its samples picked at random.
 */
export function redraw(random: Random, samples: number, literal = false): Config {
  const config: Config = {
    samples,
    path: 0,
    literal,
    picked: !literal,
    random,
    exact: literal,
    sample(v) {
      switch (v.kind) {
        case "fixed":
          return v.value;
        case "uniform":
          return v.min + random.float() * (v.max - v.min);
        case "normal":
          return random.normal() * v.stddev + v.mean;
        case "empirical":
          return v.samples.length === 0 ? 0 : v.samples[random.below(v.samples.length)]!;
        case "repeated":
          // pefigo picks one of the equal samples, which uses a random number.
          if (literal && v.count > 0) random.below(v.count);
          return v.count === 0 ? 0 : v.value;
        case "mapped":
          return v.sample(config);
      }
    },
  };
  return config;
}

/** uncertain.NewConfig(seed, samples) with Go's own random numbers. */
export function goConfig(seed: number, samples: number): Config {
  return redraw(new GoRand(seed), samples, true);
}

/** The samples of an empirical or repeated value added up one by one, as pefigo's Mean adds them. */
function sumOfSamples(v: Empirical | Repeated): number {
  let sum = 0;
  if (v.kind === "empirical") for (let i = 0; i < v.samples.length; i++) sum += v.samples[i]!;
  else for (let i = 0; i < v.count; i++) sum += v.value;
  return sum;
}

/**
 * pefigo's Mean. Of a mapped value it is 100 samples added up and divided by
 * 100, drawn with seed 42: 0.1 comes out as 0.09999999999999981.
 */
export function mean(v: Value): number {
  switch (v.kind) {
    case "fixed":
      return v.value;
    case "uniform":
      return (v.min + v.max) / 2;
    case "normal":
      return v.mean;
    case "empirical":
      return v.samples.length === 0 ? 0 : sumOfSamples(v) / v.samples.length;
    case "repeated":
      return v.count === 0 ? 0 : sumOfSamples(v) / v.count;
    case "mapped": {
      const config = goConfig(42, 100);
      let sum = 0;
      for (let i = 0; i < 100; i++) sum += v.sample(config);
      return sum / 100;
    }
  }
}

/** Between two neighbours of sorted samples, as pefigo interpolates. */
export function interpolate(sorted: ArrayLike<number>, p: number): number {
  const pos = p * (sorted.length - 1);
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sorted[lower]!;
  const weight = pos - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

/** pefigo's Quantiles: a function that gives the value below which the share p (0 to 1) of outcomes lie. A mapped value has none. */
export function quantiles(v: Value): (p: number) => number {
  const share = (p: number) => {
    if (p < 0 || p > 1) throw new Error("Quantiles: p must be in [0, 1]");
    return p;
  };
  switch (v.kind) {
    case "fixed":
      return () => v.value;
    case "empirical": {
      if (v.samples.length === 0) throw new Error("no samples to take a quantile of");
      const sorted = v.samples.slice().sort();
      return (p) => interpolate(sorted, p);
    }
    case "repeated": {
      if (v.count === 0) throw new Error("no samples to take a quantile of");
      // Between two equal samples the interpolation can still lose a last digit, as pefigo's does.
      return (p) => {
        const pos = p * (v.count - 1);
        const weight = pos - Math.floor(pos);
        return weight === 0 ? v.value : v.value * (1 - weight) + v.value * weight;
      };
    }
    case "uniform":
      return (p) => v.min + share(p) * (v.max - v.min);
    case "normal":
      return (p) => v.mean + v.stddev * Math.SQRT2 * erfinv(2 * share(p) - 1);
    case "mapped":
      throw new Error("a mapped value has no quantiles");
  }
}

/**
 * pefigo's operate: op on two fixed values is a fixed value. With an uncertain
 * one it is op on a sample of each, for every sample of the result.
 */
export function operate(config: Config, a: Value, b: Value, op: (a: number, b: number) => number): Value {
  if (a.kind === "fixed" && b.kind === "fixed") return fixed(op(a.value, b.value));
  if (!config.literal) {
    const ca = constant(a);
    const cb = ca === undefined ? undefined : constant(b);
    if (ca !== undefined && cb !== undefined) return { kind: "repeated", value: op(ca, cb), count: config.samples };
  }
  const samples = new Float64Array(config.samples);
  for (let i = 0; i < samples.length; i++) {
    config.path = i;
    // a's sample is drawn before b's, as Go evaluates them.
    const x = config.sample(a);
    samples[i] = op(x, config.sample(b));
  }
  return { kind: "empirical", samples };
}

const ADD = 0;
const SUB = 1;
const MUL = 2;
const DIV = 3;

/**
 * operate for a config that pairs samples up, on lists and numbers: the same
 * results, without a call for every sample. undefined for anything else.
 */
function together(config: Config, a: Value, b: Value, op: number): Value | undefined {
  if (config.paired !== true) return config.picked === true ? picked(config, a, b, op) : undefined;
  const xs = a.kind === "empirical" ? a.samples : undefined;
  const ys = b.kind === "empirical" ? b.samples : undefined;
  const n = config.samples;
  if (xs !== undefined && ys !== undefined) {
    if (xs.length !== n || ys.length !== n) return undefined;
    const out = new Float64Array(n);
    if (op === ADD) for (let i = 0; i < n; i++) out[i] = xs[i]! + ys[i]!;
    else if (op === SUB) for (let i = 0; i < n; i++) out[i] = xs[i]! - ys[i]!;
    else if (op === MUL) for (let i = 0; i < n; i++) out[i] = xs[i]! * ys[i]!;
    else for (let i = 0; i < n; i++) out[i] = xs[i]! / ys[i]!;
    return { kind: "empirical", samples: out };
  }
  if (xs !== undefined && (b.kind === "fixed" || b.kind === "repeated")) {
    if (xs.length !== n) return undefined;
    const y = b.value;
    const out = new Float64Array(n);
    if (op === ADD) for (let i = 0; i < n; i++) out[i] = xs[i]! + y;
    else if (op === SUB) for (let i = 0; i < n; i++) out[i] = xs[i]! - y;
    else if (op === MUL) for (let i = 0; i < n; i++) out[i] = xs[i]! * y;
    else for (let i = 0; i < n; i++) out[i] = xs[i]! / y;
    return { kind: "empirical", samples: out };
  }
  if (ys !== undefined && (a.kind === "fixed" || a.kind === "repeated")) {
    if (ys.length !== n) return undefined;
    const x = a.value;
    const out = new Float64Array(n);
    if (op === ADD) for (let i = 0; i < n; i++) out[i] = x + ys[i]!;
    else if (op === SUB) for (let i = 0; i < n; i++) out[i] = x - ys[i]!;
    else if (op === MUL) for (let i = 0; i < n; i++) out[i] = x * ys[i]!;
    else for (let i = 0; i < n; i++) out[i] = x / ys[i]!;
    return { kind: "empirical", samples: out };
  }
  return undefined;
}

/**
 * operate for a config that picks from lists at random, on lists and numbers:
 * the same picks in the same order, a's before b's for every sample.
 * undefined for anything else.
 */
function picked(config: Config, a: Value, b: Value, op: number): Value | undefined {
  const how = (v: Value) => (v.kind === "empirical" && v.samples.length > 0 ? LIST : v.kind === "fixed" || (v.kind === "repeated" && v.count > 0) ? NUMBER : v.kind === "uniform" ? UNIFORM : v.kind === "normal" ? NORMAL : OTHER);
  const ha = how(a);
  const hb = how(b);
  // Two numbers are for operate, which keeps them as one number.
  if (ha === OTHER || hb === OTHER || (ha === NUMBER && hb === NUMBER)) return undefined;
  const random = config.random;
  const n = config.samples;
  const out = new Float64Array(n);
  const xs = a.kind === "empirical" ? a.samples : EMPTY;
  const ys = b.kind === "empirical" ? b.samples : EMPTY;
  // For a number: itself. For a uniform value its min and width, for a normal one its mean and stddev.
  const [x0, x1] = a.kind === "uniform" ? [a.min, a.max - a.min] : a.kind === "normal" ? [a.mean, a.stddev] : [ha === NUMBER ? (a as Fixed).value : 0, 0];
  const [y0, y1] = b.kind === "uniform" ? [b.min, b.max - b.min] : b.kind === "normal" ? [b.mean, b.stddev] : [hb === NUMBER ? (b as Fixed).value : 0, 0];
  for (let i = 0; i < n; i++) {
    const x = ha === LIST ? xs[random.below(xs.length)]! : ha === NUMBER ? x0 : ha === UNIFORM ? x0 + random.float() * x1 : random.normal() * x1 + x0;
    const y = hb === LIST ? ys[random.below(ys.length)]! : hb === NUMBER ? y0 : hb === UNIFORM ? y0 + random.float() * y1 : random.normal() * y1 + y0;
    out[i] = op === ADD ? x + y : op === SUB ? x - y : op === MUL ? x * y : x / y;
  }
  return { kind: "empirical", samples: out };
}

const LIST = 0;
const NUMBER = 1;
const UNIFORM = 2;
const NORMAL = 3;
const OTHER = 4;
const EMPTY = new Float64Array(0);

export function add(config: Config, a: Value, b: Value): Value {
  return together(config, a, b, ADD) ?? operate(config, a, b, (x, y) => x + y);
}

export function sub(config: Config, a: Value, b: Value): Value {
  return together(config, a, b, SUB) ?? operate(config, a, b, (x, y) => x - y);
}

export function mul(config: Config, a: Value, b: Value): Value {
  return together(config, a, b, MUL) ?? operate(config, a, b, (x, y) => x * y);
}

export function div(config: Config, a: Value, b: Value): Value {
  return together(config, a, b, DIV) ?? operate(config, a, b, (x, y) => x / y);
}

/** a to the power of b, by Go's math.Pow. It fails for a negative base with an exponent that isn't whole, as pefigo panics. */
export function pow(config: Config, a: Value, b: Value): Value {
  return operate(config, a, b, powOf);
}

export function powOf(x: number, y: number): number {
  if (x < 0 && y !== Math.trunc(y)) throw new Error(`negative base ${formatFixed(x, 6)} with non-integer exponent ${formatFixed(y, 6)}`);
  return goPow(x, y);
}

/** e to the power of v, as a mapped value. */
export function exp(v: Value): Mapped {
  return mapped([v], (s) => (s.exact ? goExp(s.sample(v)) : expPortable(s.sample(v))));
}

/** pefigo's Encode: how a value is stored. Only fixed, uniform and normal values can be. */
export function encode(v: Value | undefined): string {
  switch (v?.kind) {
    case "fixed":
      return `fixed(${formatFloat(v.value)})`;
    case "uniform":
      return `uniform(${formatFloat(v.min)},${formatFloat(v.max)})`;
    case "normal":
      return `normal(${formatFloat(v.mean)},${formatFloat(v.stddev)})`;
    case undefined:
      throw new Error("unknown distribution type: ");
    default:
      // pefigo says "empirical" for a mapped value too.
      throw new Error("empirical distribution cannot be encoded");
  }
}

/** pefigo's SimpleEncode: how a form shows a value. A fixed one is just its number, and one that can't be stored is "". */
export function simpleEncode(v: Value | undefined): string {
  if (v?.kind === "fixed") return formatFloat(v.value);
  try {
    return encode(v);
  } catch {
    return "";
  }
}

/** pefigo's Decode: the value of a stored text. It throws for a text that isn't one, with pefigo's message. */
export function decode(encoded: string): Value {
  try {
    return decodeValue(encoded);
  } catch (err) {
    throw new Error(`decoding value: ${(err as Error).message}`);
  }
}

function decodeValue(encoded: string): Value {
  const open = encoded.indexOf("(");
  if (open < 0 || open + 1 >= encoded.length) throw new Error(`invalid encoded string: ${encoded}`);
  const kind = encoded.slice(0, open);
  const number = (what: string, from: number, until: string): [number, number] => {
    try {
      return floatUntil(encoded, from, until);
    } catch (err) {
      throw new Error(`parsing ${what}: ${(err as Error).message}`);
    }
  };
  switch (kind) {
    case "fixed":
      // What follows the closing parenthesis is not looked at.
      return fixed(number("fixed value", open + 1, ")")[1]);
    case "uniform": {
      const [comma, min] = number("uniform min", open + 1, ",");
      const [, max] = number("uniform max", comma + 1, ")");
      const v = uniform(min, max);
      if (!valid(v)) throw new Error(`invalid uniform distribution (${formatFixed(min, 6)}, ${formatFixed(max, 6)})`);
      return v;
    }
    case "normal": {
      const [comma, mean] = number("normal mean", open + 1, ",");
      const [, stddev] = number("normal stddev", comma + 1, ")");
      const v = normal(mean, stddev);
      if (!valid(v)) throw new Error(`invalid normal distribution: mean ${formatFixed(mean, 6)}, stddev ${formatFixed(stddev, 6)}`);
      return v;
    }
  }
  throw new Error(`unknown distribution type: ${kind}`);
}

/** The number from start up to the first `until`, and where that is. Spaces and newlines around the number are allowed. */
function floatUntil(encoded: string, start: number, until: string): [number, number] {
  const end = encoded.indexOf(until, start);
  if (end < 0 || end === start) throw new Error(`no number found before ${until} in ${encoded}`);
  const text = encoded.slice(start, end).replace(/^[ \n]+|[ \n]+$/g, "");
  const num = parseFloat64(text);
  if (num === null) throw new Error(`parsing float: strconv.ParseFloat: parsing ${JSON.stringify(text)}: ${outOfRange(text) ? "value out of range" : "invalid syntax"}`);
  return [end, num];
}

/** Whether a text that Go's ParseFloat refuses is a number too large for it. */
function outOfRange(text: string): boolean {
  return /^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)(e[+-]?[0-9]+)?$/i.test(text.replaceAll("_", ""));
}
