// Draws an address as a QR code, as ISO/IEC 18004 says. Only what addresses
// need: bytes, at the level of correction that survives some wear on a paper
// (M, 15 %), and up to 213 of them.

/** For versions 1 to 10: how many bytes of correction each block has, and how many blocks there are. */
const CORRECTION = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
/** Where the small squares are, in both directions. */
const ALIGNMENT = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** Rows of modules, true where it's dark. Without the white border of four that it needs around it. */
export type Code = boolean[][];

/** Makes the smallest code that has the text. */
export function qrCode(text: string): Code {
  const data = new TextEncoder().encode(text);
  for (let version = 1; version <= 10; version++) {
    const { bytes, correction, blocks } = room(version);
    const header = version < 10 ? 2 : 3; // in bytes, rounded up: what it is, and how long
    if (data.length + header <= bytes - correction * blocks) return draw(version, withCorrection(version, packed(version, data)));
  }
  throw new Error("too long for a QR code");
}

function room(version: number): { bytes: number; correction: number; blocks: number } {
  const squares = version === 1 ? 0 : Math.floor(version / 7) + 2;
  let modules = (16 * version + 128) * version + 64;
  if (squares) modules -= (25 * squares - 10) * squares - 55;
  if (version >= 7) modules -= 36;
  return { bytes: modules >> 3, correction: CORRECTION[version - 1]!, blocks: BLOCKS[version - 1]! };
}

/** The data with what comes before it, filled up to what fits. */
function packed(version: number, data: Uint8Array): number[] {
  const { bytes, correction, blocks } = room(version);
  const size = bytes - correction * blocks;
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(0b0100, 4);
  put(data.length, version < 10 ? 8 : 16);
  for (const byte of data) put(byte, 8);
  put(0, 4);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((sum, bit, at) => sum | (bit << (7 - at)), 0));
  for (let fill = 0xec; out.length < size; fill ^= 0xec ^ 0x11) out.push(fill);
  return out;
}

/** Multiplies in the field that the correction is calculated in. */
function times(a: number, b: number): number {
  let product = 0;
  for (let i = 7; i >= 0; i--) product = (product << 1) ^ ((product >> 7) * 0x11d) ^ (((b >> i) & 1) * a);
  return product;
}

function divisor(degree: number): number[] {
  const out = [...new Array<number>(degree - 1).fill(0), 1];
  for (let i = 0, root = 1; i < degree; i++, root = times(root, 2)) {
    for (let j = 0; j < degree; j++) out[j] = times(out[j]!, root) ^ (out[j + 1] ?? 0);
  }
  return out;
}

/** Splits the data into blocks, and takes a byte of each in turn, so that one stain doesn't spoil a whole block. */
function withCorrection(version: number, data: number[]): number[] {
  const { bytes, correction, blocks } = room(version);
  const by = divisor(correction);
  const short = Math.floor(bytes / blocks) - correction;
  const long = bytes % blocks; // how many blocks have one more
  const parts: number[][] = [];
  const checks: number[][] = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    const part = data.slice(at, (at += short + (i < blocks - long ? 0 : 1)));
    const rest = new Array<number>(correction).fill(0);
    for (const byte of part) {
      const factor = byte ^ rest.shift()!;
      rest.push(0);
      by.forEach((value, j) => (rest[j]! ^= times(value, factor)));
    }
    parts.push(part);
    checks.push(rest);
  }
  const inTurn = (from: number[][], length: number) => Array.from({ length }, (_, i) => from.flatMap((part) => part[i] ?? [])).flat();
  return [...inTurn(parts, short + 1), ...inTurn(checks, correction)];
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Adds the rest of a division to a number, which corrects errors in it. */
function corrected(value: number, by: number, bits: number): number {
  let rest = value;
  for (let i = 0; i < bits; i++) rest = (rest << 1) ^ ((rest >> (bits - 1)) * by);
  return (value << bits) | rest;
}

function draw(version: number, bytes: number[]): Code {
  const size = 17 + 4 * version;
  const code: Code = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  /** What isn't data, which the mask leaves alone. */
  const fixed: Code = code.map((row) => [...row]);
  const set = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    code[y]![x] = dark;
    fixed[y]![x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dx = -4; dx <= 4; dx++) {
      for (let dy = -4; dy <= 4; dy++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const squares = ALIGNMENT[version - 1]!;
  for (const cx of squares) {
    for (const cy of squares) {
      // Three of the corners have the large squares.
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  if (version >= 7) {
    const bits = corrected(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const [a, b, dark] = [size - 11 + (i % 3), Math.floor(i / 3), ((bits >> i) & 1) === 1];
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  const setFormat = (mask: number) => {
    // Level M is 00, so only the mask is left to say.
    const bits = corrected(mask, 0x537, 10) ^ 0x5412;
    const dark = (i: number) => ((bits >> i) & 1) === 1;
    for (let i = 0; i < 15; i++) {
      // Down the right of the first square and along its bottom, past the lines there,
      if (i < 8) set(8, i < 6 ? i : i + 1, dark(i));
      else set(i === 8 ? 7 : 14 - i, 8, dark(i));
      // and once more by the two others.
      if (i < 8) set(size - 1 - i, 8, dark(i));
      else set(8, size - 15 + i, dark(i));
    }
    set(8, size - 8, true);
  };
  setFormat(0); // so that its place is taken

  // Two columns at a time from the right, up and down in turn.
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const y = ((right + 1) & 2) === 0 ? size - 1 - i : i;
      for (const x of [right, right - 1]) {
        if (fixed[y]![x]) continue;
        code[y]![x] = (((bytes[at >> 3] ?? 0) >> (7 - (at & 7))) & 1) === 1;
        at++;
      }
    }
  }

  const flip = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]![x] && MASKS[mask]!(x, y)) code[y]![x] = !code[y]![x];
  };
  const scores = MASKS.map((_, mask) => {
    flip(mask);
    setFormat(mask);
    const score = penalty(code);
    flip(mask);
    return score;
  });
  const best = scores.indexOf(Math.min(...scores));
  flip(best);
  setFormat(best);
  return code;
}

/** How hard a code is to read: long lines, blocks, what looks like a corner, and too much of one color. */
function penalty(code: Code): number {
  const size = code.length;
  let score = 0;
  for (const rows of [code, code.map((_, x) => code.map((row) => row[x]!))]) {
    for (const row of rows) {
      const line = row.map((dark) => (dark ? "1" : "0")).join("");
      for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2;
      for (let i = 0; i + 11 <= size; i++) if (["10111010000", "00001011101"].includes(line.slice(i, i + 11))) score += 40;
    }
  }
  for (let y = 1; y < size; y++) {
    for (let x = 1; x < size; x++) if (code[y]![x] === code[y]![x - 1] && code[y]![x] === code[y - 1]![x] && code[y]![x] === code[y - 1]![x - 1]) score += 3;
  }
  const dark = code.flat().filter(Boolean).length / size ** 2;
  return score + Math.floor(Math.abs(dark * 100 - 50) / 5) * 10;
}

/** The d of a path that draws the dark modules, each one wide and high. */
export const drawing = (code: Code): string =>
  code.flatMap((row, y) => [...row.map((dark) => (dark ? "1" : "0")).join("").matchAll(/1+/g)].map((run) => `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`)).join("");
