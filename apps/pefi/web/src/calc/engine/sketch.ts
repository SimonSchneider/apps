/**
 * Quantiles of more samples than can be kept: the sorted samples of the first
 * chunk are the edges of bins, and of every later sample only its bin is
 * counted. The smallest and the largest few are kept themselves, and while
 * all the samples beyond the outermost edge are among them, half of them are
 * made a bin of their own: so the bins get smaller towards both ends.
 *
 * With the samples of the first chunk only, the answers are exact. After that
 * a quantile is off by a part of a bin, which holds 1/257 of the samples on
 * average (how far is measured in calc-engine-stats.test.ts).
 */
import { interpolate } from "../uncertain.ts";

/** The most edges that come from the first samples. */
const EDGES = 256;
/** How many of the smallest and of the largest samples are kept as they are. */
const ENDS = 16;
/** How many edges can be added at each end. Each one halves what is beyond it, so they last for millions of samples. */
const SPARE = 24;
const SLOTS = 512;
/** Where a slot has more edges than this, they are halved until it doesn't. */
const SCAN = 4;

export interface Sketch {
  /**
   * The edges in use are start to end - 1, sorted. Bin i holds the samples
   * above edges[i - 1], up to and including edges[i]. Bin start holds
   * everything up to its edge, and bin end those above every edge.
   */
  readonly edges: Float64Array;
  readonly bins: Uint32Array;
  start: number;
  end: number;
  /** The smallest samples so far, smallest first, and the largest, largest first. */
  readonly smallest: Float64Array;
  readonly largest: Float64Array;
  /** How many of each are filled in. */
  ends: number;
  // To find a sample's bin without a search: the range of the first edges cut into SLOTS equal parts,
  // and for each part the first edge in it or beyond. The last one is for what is beyond them all.
  readonly low: number;
  readonly perUnit: number;
  readonly first: Uint16Array;
  /** Nothing reads this. insertAll leaves a sum here so that what it reads isn't optimised away. */
  read: number;
}

/** The part of the edges' range a value is in. A greater value is never in an earlier part. */
function slotOf(low: number, perUnit: number, value: number): number {
  const at = (value - low) * perUnit;
  // Compared before it is cut to a whole number, which a very large one doesn't survive.
  return at >= SLOTS ? SLOTS - 1 : at > 0 ? at | 0 : 0;
}

/**
 * A sketch with the bins that these first samples make, and none of them
 * counted yet. The samples are sorted. many is a number that many of the
 * samples to come are, if there is one: it gets a bin of its own.
 */
export function newSketch(sorted: ArrayLike<number>, many?: number): Sketch {
  const given = sorted.length;
  const size = Math.min(given, EDGES) + (many === undefined ? 0 : 2) + 2 * SPARE;
  // One piece of memory for all of it, which is much quicker to get than five.
  const buffer = new ArrayBuffer((size + 2 * ENDS) * 8 + (size + 1) * 4 + (SLOTS + 1) * 2);
  const edges = new Float64Array(buffer, 0, size);
  let end = SPARE;
  if (given <= EDGES) for (let i = 0; i < given; i++) edges[end++] = sorted[i]!;
  // Of more samples than there are edges, those that are evenly apart.
  else for (let i = 0; i < given; i++) if (Math.floor(((i + 1) * EDGES) / given) > Math.floor((i * EDGES) / given)) edges[end++] = sorted[i]!;
  if (many !== undefined) {
    // Twice, as a number that several of the first samples are.
    edges[end++] = many;
    edges[end++] = many;
    edges.subarray(SPARE, end).sort();
  }
  const low = edges[SPARE]!;
  const range = edges[end - 1]! - low;
  const perUnit = range > 0 && Number.isFinite(SLOTS / range) ? SLOTS / range : 0;
  const first = new Uint16Array(buffer, (size + 2 * ENDS) * 8 + (size + 1) * 4, SLOTS + 1);
  let edge = SPARE;
  for (let slot = 0; slot < SLOTS; slot++) {
    while (edge < end && slotOf(low, perUnit, edges[edge]!) < slot) edge++;
    first[slot] = edge;
  }
  first[SLOTS] = end;
  return {
    edges,
    bins: new Uint32Array(buffer, (size + 2 * ENDS) * 8, size + 1),
    start: SPARE,
    end,
    smallest: new Float64Array(buffer, size * 8, ENDS).fill(Infinity),
    largest: new Float64Array(buffer, (size + ENDS) * 8, ENDS).fill(-Infinity),
    ends: 0,
    low,
    perUnit,
    first,
    read: 0,
  };
}

/** Counts the samples of a chunk. */
export function insertAll(sketch: Sketch, samples: ArrayLike<number>): void {
  // The sketches of a forecast are tens of megabytes, and a sample's bin is anywhere in this one. Read through
  // in order first, a number of each 64 bytes, the memory comes in ahead of the reading instead of at every
  // lookup: measured on a household of 26 accounts, that takes 15 % off the whole forecast.
  const { edges, bins, first } = sketch;
  let read = 0;
  for (let i = 0; i < edges.length; i += 8) read += edges[i]!;
  for (let i = 0; i < bins.length; i += 16) read += bins[i]!;
  for (let i = 0; i < first.length; i += 32) read += first[i]!;
  sketch.read = read;
  for (let i = 0; i < samples.length; i++) insert(sketch, samples[i]!, 1);
}

/** Counts a sample, count times. */
export function insert(sketch: Sketch, value: number, count: number): void {
  const { edges, bins, end } = sketch;
  let bin: number;
  if (value <= edges[SPARE]!) {
    // Up to the first of the first edges: among the few edges added below it.
    bin = sketch.start;
  } else {
    // The edges before the value's part of the range are below it, and those from the next part on are above it.
    const slot = slotOf(sketch.low, sketch.perUnit, value);
    bin = sketch.first[slot]!;
    let above = sketch.first[slot + 1]!;
    while (above - bin > SCAN) {
      const middle = (bin + above) >>> 1;
      if (edges[middle]! < value) bin = middle + 1;
      else above = middle;
    }
  }
  while (bin < end && edges[bin]! < value) bin++;
  // Where several edges are one number, many samples are: those go to the last of them, a bin without width, so that the bin before it has only what is below.
  if (bin < end && edges[bin] === value) while (bin + 1 < end && edges[bin + 1] === value) bin++;
  bins[bin]! += count;
  keep(sketch, value, Math.min(count, ENDS));
  split(sketch, bin);
}

/** Puts a sample that was counted so many times among the smallest and the largest, if it is one of them. */
function keep(sketch: Sketch, value: number, times: number): void {
  const { smallest, largest } = sketch;
  for (let i = times; i > 0; i--) {
    if (sketch.ends < ENDS) sketch.ends++;
    else if (!(value < smallest[ENDS - 1]!) && !(value > largest[ENDS - 1]!)) break;
    // Each list keeps its order: the value moves in from the far end to its place.
    if (value < smallest[ENDS - 1]!) {
      let at = ENDS - 1;
      for (; at > 0 && smallest[at - 1]! > value; at--) smallest[at] = smallest[at - 1]!;
      smallest[at] = value;
    }
    if (value > largest[ENDS - 1]!) {
      let at = ENDS - 1;
      for (; at > 0 && largest[at - 1]! < value; at--) largest[at] = largest[at - 1]!;
      largest[at] = value;
    }
  }
}

/** Splits an outermost bin that a sample just went to, if it has exactly the kept samples in it: then it is known where they are, and the outer half gets an edge of its own. */
function split(sketch: Sketch, bin: number): void {
  const { edges, bins, smallest, largest, start, end } = sketch;
  if (sketch.ends < ENDS) return;
  if (bin === start && bins[start] === ENDS && start > 0) {
    const edge = smallest[ENDS / 2 - 1]!;
    if (edge < edges[start]!) {
      let below = ENDS / 2;
      while (smallest[below] === edge) below++;
      edges[start - 1] = edge;
      bins[start - 1] = below;
      bins[start] = ENDS - below;
      sketch.start = start - 1;
    }
  } else if (bin === end && bins[end] === ENDS && end < edges.length) {
    const edge = largest[ENDS / 2]!;
    let above = ENDS / 2;
    while (above > 0 && largest[above - 1] === edge) above--;
    if (above > 0) {
      edges[end] = edge;
      bins[end] = ENDS - above;
      bins[end + 1] = above;
      sketch.end = end + 1;
    }
  }
}

/**
 * Quantiles from a sketch of count samples. The sorted samples are taken to
 * lie evenly within each bin, the last on the bin's edge, and a quantile is
 * interpolated between two of them as pefigo does.
 */
export function quantilesOf(sketch: Sketch, count: number): (p: number) => number {
  const { edges, bins, smallest, largest, start, end } = sketch;
  const ends = Math.min(sketch.ends, count);
  // The sample at a whole rank, counted from 0.
  const at = (rank: number): number => {
    if (rank < ends) return smallest[rank]!;
    if (rank >= count - ends) return largest[count - 1 - rank]!;
    let before = 0;
    let bin = start;
    while (bin < end && before + bins[bin]! <= rank) before += bins[bin++]!;
    const n = bins[bin]!;
    const within = rank - before;
    if (bin === start) {
      // Below the first edge: the kept ones, then evenly up to the edge, which is a sample itself.
      const kept = Math.min(ends, n);
      return smallest[kept - 1]! + ((edges[start]! - smallest[kept - 1]!) * (within - kept + 1)) / (n - kept);
    }
    if (bin === end) {
      // Above the last edge: evenly up to the kept ones.
      const kept = Math.min(ends, n);
      return edges[end - 1]! + ((largest[kept - 1]! - edges[end - 1]!) * (within + 1)) / (n - kept + 1);
    }
    const low = edges[bin - 1]!;
    return low + ((edges[bin]! - low) * (within + 1)) / n;
  };
  return (p) => {
    const pos = p * (count - 1);
    const lower = Math.floor(pos);
    const upper = Math.ceil(pos);
    return lower === upper ? at(lower) : interpolate([at(lower), at(upper)], pos - lower);
  };
}
