/**
 * Numbers as Go reads and writes them. pefigo's forms and its stored values go
 * through Go's strconv, which takes and gives other texts than JavaScript's
 * Number and toString: 1_000 and 0x1p-2 are numbers, 1e400 is an error, and a
 * number is never written with an exponent.
 */

/** strconv.ParseFloat(s, 64): the number of a text, or null where Go gives an error. */
export function parseFloat64(s: string): number | null {
  if (/^[+-]?[iI][nN][fF]([iI][nN][iI][tT][yY])?$/.test(s)) return s[0] === "-" ? -Infinity : Infinity;
  if (/^[nN][aA][nN]$/.test(s)) return NaN;

  let i = 0;
  const neg = s[0] === "-";
  if (neg || s[0] === "+") i++;
  const hex = i + 2 < s.length && s[i] === "0" && (s[i + 1] === "x" || s[i + 1] === "X");
  if (hex) i += 2;

  // The digits, with one point. Underscores are skipped here and checked below.
  const start = i;
  let sawDot = false;
  let sawDigits = false;
  for (; i < s.length; i++) {
    const c = s[i]!;
    if (c === "_") continue;
    if (c === ".") {
      if (sawDot) break;
      sawDot = true;
    } else if (isDigit(c) || (hex && /[a-fA-F]/.test(c))) sawDigits = true;
    else break;
  }
  if (!sawDigits) return null;
  const digits = s.slice(start, i).replaceAll("_", "");

  // Go stops counting an exponent at five digits, which is far out of range already.
  let exponent = 0;
  if (i < s.length && (hex ? "pP" : "eE").includes(s[i]!)) {
    i++;
    const sign = s[i] === "-" ? -1 : 1;
    if (s[i] === "-" || s[i] === "+") i++;
    if (i >= s.length || !isDigit(s[i]!)) return null;
    for (; i < s.length && (isDigit(s[i]!) || s[i] === "_"); i++) {
      if (s[i] !== "_" && exponent < 10_000) exponent = exponent * 10 + Number(s[i]);
    }
    exponent *= sign;
  } else if (hex) return null; // a hexadecimal number needs its p

  if (i !== s.length) return null;
  if (s.includes("_") && !underscoresBetweenDigits(s)) return null;

  const value = hex ? hexFloat(digits, exponent) : Number(`${digits}e${exponent}`);
  if (!Number.isFinite(value)) return null; // out of range
  return neg ? -value : value;
}

function isDigit(c: string): boolean {
  return c >= "0" && c <= "9";
}

/** Go's underscoreOK: an underscore has a digit, or the 0x, before it and a digit after it. */
function underscoresBetweenDigits(s: string): boolean {
  let i = s[0] === "-" || s[0] === "+" ? 1 : 0;
  let saw = "^";
  let hex = false;
  if (s.length - i >= 2 && s[i] === "0" && /[bBoOxX]/.test(s[i + 1]!)) {
    hex = s[i + 1] === "x" || s[i + 1] === "X";
    i += 2;
    saw = "0";
  }
  for (; i < s.length; i++) {
    const c = s[i]!;
    if (isDigit(c) || (hex && /[a-fA-F]/.test(c))) saw = "0";
    else if (c === "_") {
      if (saw !== "0") return false;
      saw = "_";
    } else {
      if (saw === "_") return false;
      saw = "!";
    }
  }
  return saw !== "_";
}

const bits = new DataView(new ArrayBuffer(8));

/** Go's atofHex: hexadecimal digits with a point, times 2 to the exponent, rounded half to even. Infinity when out of range. */
function hexFloat(digits: string, exponent: number): number {
  let mantissa = 0n;
  let truncated = false;
  let counted = 0;
  let afterPoint = 0;
  let sawDot = false;
  let leading = true;
  for (const c of digits) {
    if (c === ".") {
      sawDot = true;
      continue;
    }
    if (sawDot) afterPoint++;
    if (c === "0" && leading) continue;
    leading = false;
    if (counted < 16) {
      mantissa = mantissa * 16n + BigInt(parseInt(c, 16));
      counted++;
    } else {
      // The digits a uint64 has no room for only matter as "something more".
      if (c !== "0") truncated = true;
      afterPoint--;
    }
  }
  if (mantissa === 0n) return 0;
  let exp = exponent - 4 * afterPoint + 52;

  // A leading 1 followed by 52 bits, and two more to round by.
  while (mantissa >> 54n === 0n) {
    mantissa <<= 1n;
    exp--;
  }
  if (truncated) mantissa |= 1n;
  while (mantissa >> 55n !== 0n) {
    mantissa = (mantissa >> 1n) | (mantissa & 1n);
    exp++;
  }
  while (mantissa > 1n && exp < -1022 - 2) {
    mantissa = (mantissa >> 1n) | (mantissa & 1n);
    exp++;
  }
  // Up when the two bits say more than a half, or a half and the last bit kept is odd.
  const half = (mantissa & 3n) | ((mantissa >> 2n) & 1n);
  mantissa >>= 2n;
  exp += 2;
  if (half === 3n) {
    mantissa++;
    if (mantissa === 1n << 53n) {
      mantissa >>= 1n;
      exp++;
    }
  }
  if (mantissa >> 52n === 0n) exp = -1023; // denormal or zero
  if (exp > 1023) return Infinity;
  bits.setBigUint64(0, (mantissa & ((1n << 52n) - 1n)) | (BigInt(exp + 1023) << 52n));
  return bits.getFloat64(0);
}

/** strconv.FormatFloat(x, 'f', -1, 64): the shortest text that reads back as x, never with an exponent. */
export function formatFloat(x: number): string {
  const special = notFinite(x);
  if (special !== undefined) return special;
  const sign = x < 0 || Object.is(x, -0) ? "-" : "";
  // JavaScript finds the same shortest digits, but writes large and small numbers with an exponent.
  const [mantissa, exponent] = String(Math.abs(x)).split("e") as [string, string | undefined];
  if (exponent === undefined) return sign + mantissa;
  const [whole, fraction = ""] = mantissa.split(".") as [string, string | undefined];
  const point = whole.length + Number(exponent);
  const all = whole + fraction;
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${all}`;
  if (point >= all.length) return sign + all + "0".repeat(point - all.length);
  return `${sign}${all.slice(0, point)}.${all.slice(point)}`;
}

/** strconv.FormatFloat(x, 'f', decimals, 64): x with that many decimals, rounded half to even from its exact value. */
export function formatFixed(x: number, decimals: number): string {
  const special = notFinite(x);
  if (special !== undefined) return special;
  bits.setFloat64(0, x);
  const raw = bits.getBigUint64(0);
  const biased = Number((raw >> 52n) & 0x7ffn);
  const fraction = raw & ((1n << 52n) - 1n);
  // x is mantissa × 2^exponent, exactly.
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n);
  const exponent = (biased === 0 ? 1 : biased) - 1075;
  const scaled = mantissa * 10n ** BigInt(decimals);
  let n: bigint;
  if (exponent >= 0) n = scaled << BigInt(exponent);
  else {
    const divisor = 1n << BigInt(-exponent);
    n = scaled / divisor;
    const twice = (scaled % divisor) * 2n;
    if (twice > divisor || (twice === divisor && (n & 1n) === 1n)) n++;
  }
  const text = n.toString().padStart(decimals + 1, "0");
  const sign = raw >> 63n === 1n ? "-" : "";
  if (decimals === 0) return sign + text;
  return `${sign}${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

function notFinite(x: number): string | undefined {
  if (Number.isNaN(x)) return "NaN";
  if (x === Infinity) return "+Inf";
  if (x === -Infinity) return "-Inf";
  return undefined;
}

/** math.Round: to the nearest whole number, and a half away from zero, where Math.round takes it up. */
export function round(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

const MIN_INT64 = -(2n ** 63n);
const MAX_INT64 = 2n ** 63n - 1n;

/** strconv.ParseInt(s, 10, 64): a whole number with an optional sign, or null where Go gives an error. */
export function parseInt64(s: string): bigint | null {
  if (!/^[+-]?[0-9]+$/.test(s)) return null;
  const n = BigInt(s);
  return n < MIN_INT64 || n > MAX_INT64 ? null : n;
}

/** What Go's int64 keeps of a whole number that doesn't fit: it wraps around. */
export function wrapInt64(n: bigint): bigint {
  return BigInt.asIntN(64, n);
}

/** Go's int64(x) on the processors pefigo runs on: the fraction is dropped, and what doesn't fit, or isn't a number, is the smallest int64. */
export function toInt64(x: number): bigint {
  if (!(x >= -(2 ** 63) && x < 2 ** 63)) return MIN_INT64;
  return BigInt(Math.trunc(x));
}

/** strings.TrimSpace. JavaScript's trim differs on two characters: it leaves U+0085 and takes U+FEFF. */
export function trimSpace(s: string): string {
  let from = 0;
  let to = s.length;
  while (from < to && isSpace(s.charCodeAt(from))) from++;
  while (to > from && isSpace(s.charCodeAt(to - 1))) to--;
  return s.slice(from, to);
}

function isSpace(c: number): boolean {
  return (
    (c >= 0x09 && c <= 0x0d) || c === 0x20 || c === 0x85 || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000
  );
}

/** math.Min. It differs from Math.min in one case: of -Infinity and what isn't a number it is -Infinity. */
export function min(x: number, y: number): number {
  return x === -Infinity || y === -Infinity ? -Infinity : Math.min(x, y);
}

/** math.Max. It differs from Math.max in one case: of Infinity and what isn't a number it is Infinity. */
export function max(x: number, y: number): number {
  return x === Infinity || y === Infinity ? Infinity : Math.max(x, y);
}
