/**
 * Go's math.Log, Exp, Pow and Erfinv, as pefigo's processor works them out.
 * JavaScript's own differ from them in the last bit for some inputs, and a
 * fixed growth rate goes through Pow every day. Used for the numbers that
 * must be pefigo's: one number at a time, not in the loops over paths.
 *
 * On amd64, Go's Log and Exp are assembly. Exp uses fused multiply-adds where
 * the processor has them, as every one pefigo has run on does.
 */

// A number's bits. Typed arrays have the processor's byte order, which is little-endian everywhere a browser runs.
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const LOW = 0;
const HIGH = 1;

/** 2 to the power of e, for a whole e from -1022 to 1023. */
function pow2(e: number): number {
  return POWERS_OF_TWO[e + 1022]!;
}

// From a table: writing a number's two halves and reading it back whole is slow.
const POWERS_OF_TWO = new Float64Array(2046);
for (let e = -1022; e <= 1023; e++) {
  u32[LOW] = 0;
  u32[HIGH] = (e + 1023) << 20;
  POWERS_OF_TWO[e + 1022] = f64[0]!;
}

/** math.Log on amd64 (log_amd64.s). */
export function log(x: number): number {
  if (x === 0) return -Infinity;
  if (x < 0) return NaN;
  if (!(x < Infinity)) return x; // +Inf or NaN

  // f1 is the fraction in [0.5, 1) and k the exponent. The assembly doesn't normalize a subnormal first.
  f64[0] = x;
  let k = ((u32[HIGH]! >>> 20) & 0x7ff) - 0x3fe;
  u32[HIGH] = (u32[HIGH]! & 0x000fffff) | 0x3fe00000;
  let f1 = f64[0]!;
  if (f1 < Math.SQRT1_2) {
    k -= 1;
    f1 *= 2;
  }
  const f = f1 - 1;
  const s = f / (2 + f);
  const s2 = s * s;
  const s4 = s2 * s2;
  const t1 = s2 * (0.666666666666673513 + s4 * (0.2857142874366239149 + s4 * (0.1818357216161805012 + s4 * 0.1479819860511658591)));
  const t2 = s4 * (0.3999999999940941908 + s4 * (0.2222219843214978396 + s4 * 0.1531383769920937332));
  const hfsq = 0.5 * f * f;
  return k * 0.693147180369123816490 - (hfsq - (s * (hfsq + (t1 + t2)) + k * 1.90821492927058770002e-10) - f);
}

/** a + b as [sum, what rounding lost]. */
function twoSum(a: number, b: number): [number, number] {
  const s = a + b;
  const bb = s - a;
  return [s, a - (s - bb) + (b - bb)];
}

/** a * b as [product, what rounding lost]: Dekker's product with Veltkamp's split. */
function twoProduct(a: number, b: number): [number, number] {
  const p = a * b;
  const ca = 134217729 * a;
  const ah = ca - (ca - a);
  const al = a - ah;
  const cb = 134217729 * b;
  const bh = cb - (cb - b);
  const bl = b - bh;
  return [p, ah * bh - p + ah * bl + al * bh + al * bl];
}

/** a + b rounded to odd: when it isn't exact, the neighbour whose last bit is set. */
function addToOdd(a: number, b: number): number {
  const [s, lost] = twoSum(a, b);
  if (lost === 0) return s;
  f64[0] = s;
  if ((u32[LOW]! & 1) === 1) return s;
  // One step towards the exact sum.
  if (lost > 0 === s > 0) {
    u32[LOW] = u32[LOW]! + 1;
    if (u32[LOW] === 0) u32[HIGH] = u32[HIGH]! + 1;
  } else {
    if (u32[LOW] === 0) u32[HIGH] = u32[HIGH]! - 1;
    u32[LOW] = u32[LOW]! - 1;
  }
  return f64[0]!;
}

/**
 * a * b + c rounded once, as the processor's fused multiply-add does it.
 * After Boldo and Melquiond, "Emulation of a FMA and correctly rounded sums",
 * 2008. Not for results near the smallest or largest numbers.
 */
export function fma(a: number, b: number, c: number): number {
  const [uh, ul] = twoProduct(a, b);
  const [th, tl] = twoSum(c, ul);
  const [vh, vl] = twoSum(uh, th);
  return vh + addToOdd(tl, vl);
}

/** To the nearest whole number and a half to the even one, as the processor converts to an integer. */
function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** math.Exp on amd64 with fused multiply-add (exp_amd64.s). */
export function exp(x: number): number {
  if (Number.isNaN(x) || x === Infinity) return x;
  if (x === -Infinity) return 0;
  if (x > 7.09782712893384e2) return Infinity;
  const k = roundHalfEven(x * 1.4426950408889634);
  // Beyond what the processor's 32-bit exponent holds, the assembly ends in 0 as well.
  if (k < -1075) return 0;

  // x less k times ln 2, in two parts, and a sixteenth of that.
  let r = fma(-0.69314718055966295651160180568695068359375, k, x);
  r = fma(-0.28235290563031577122588448175013436025525412068e-12, k, r);
  r *= 0.0625;
  let p = 2.4801587301587301587e-5;
  p = fma(p, r, 1.984126984126984127e-4);
  p = fma(p, r, 1.3888888888888888889e-3);
  p = fma(p, r, 8.3333333333333333333e-3);
  p = fma(p, r, 4.1666666666666666667e-2);
  p = fma(p, r, 1.6666666666666666667e-1);
  p = fma(p, r, 0.5);
  p = fma(p, r, 1);
  // e^r - 1, squared up four times to e^(16r) - 1.
  let y = r * p;
  y *= y + 2;
  y *= y + 2;
  y *= y + 2;
  y = fma(y + 2, y, 1);

  if (k + 1023 <= 0) {
    if (k + 1023 < -52) return 0;
    return y * pow2(k + 1022) * pow2(-1022);
  }
  if (k + 1023 >= 0x7ff) return Infinity;
  return y * pow2(k);
}

/**
 * e to the power of x by Go's portable routine (exp.go, after FreeBSD's
 * e_exp.c), which has only additions, multiplications and divisions. It is
 * within a unit in the last place, a few nanoseconds, and gives the same bits
 * in every browser, which Math.exp doesn't promise. The loops over paths use
 * it, where no number of pefigo's has to be met.
 */
export function expPortable(x: number): number {
  if (x !== x || x === Infinity) return x;
  if (x === -Infinity) return 0;
  if (x > 7.09782712893383973096e2) return Infinity;
  if (x < -7.4513321910194110842e2) return 0;
  if (-3.725290298461914e-9 < x && x < 3.725290298461914e-9) return 1 + x;
  // Cut off towards 0, as Go's int().
  const k = x < 0 ? (1.442695040888963387 * x - 0.5) | 0 : (1.442695040888963387 * x + 0.5) | 0;
  const hi = x - k * 6.9314718036912381649e-1;
  const lo = k * 1.90821492927058770002e-10;
  const r = hi - lo;
  const t = r * r;
  const c = r - t * (1.66666666666666657415e-1 + t * (-2.77777777770155933842e-3 + t * (6.61375632143793436117e-5 + t * (-1.6533902205465251539e-6 + t * 4.13813679705723846039e-8))));
  const y = 1 - (lo - (r * c) / (2 - c) - hi);
  return k > -1000 && k < 1000 ? y * POWERS_OF_TWO[k + 1022]! : ldexp(y, k);
}

/** math.Frexp: x as a fraction in [0.5, 1) times 2 to a whole power. */
function frexp(x: number): [number, number] {
  if (x === 0 || !Number.isFinite(x)) return [x, 0];
  let e = 0;
  if (Math.abs(x) < 2.2250738585072014e-308) {
    x *= 4503599627370496;
    e = -52;
  }
  f64[0] = x;
  e += ((u32[HIGH]! >>> 20) & 0x7ff) - 1022;
  u32[HIGH] = (u32[HIGH]! & 0x800fffff) | 0x3fe00000;
  return [f64[0]!, e];
}

/** math.Ldexp: frac times 2 to the power of e. */
function ldexp(frac: number, e: number): number {
  if (frac === 0 || !Number.isFinite(frac)) return frac;
  if (Math.abs(frac) < 2.2250738585072014e-308) {
    frac *= 4503599627370496;
    e -= 52;
  }
  f64[0] = frac;
  e += ((u32[HIGH]! >>> 20) & 0x7ff) - 1023;
  if (e < -1075) return frac < 0 ? -0 : 0;
  if (e > 1023) return frac < 0 ? -Infinity : Infinity;
  let m = 1;
  if (e < -1022) {
    e += 53;
    m = 1 / 9007199254740992;
  }
  u32[HIGH] = (u32[HIGH]! & 0x800fffff) | ((e + 1023) << 20);
  return m * f64[0]!;
}

function isOddInt(x: number): boolean {
  if (Math.abs(x) >= 9007199254740992) return false;
  return Number.isInteger(x) && Math.abs(x) % 2 === 1;
}

/** math.Pow: the fraction of y through Exp and Log, the whole part by squaring. */
export function pow(x: number, y: number): number {
  if (y === 0 || x === 1) return 1;
  if (y === 1) return x;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === 0) {
    if (y < 0) return Object.is(x, -0) && isOddInt(y) ? -Infinity : Infinity;
    return Object.is(x, -0) && isOddInt(y) ? x : 0;
  }
  if (y === Infinity || y === -Infinity) {
    if (x === -1) return 1;
    return Math.abs(x) < 1 === (y === Infinity) ? 0 : Infinity;
  }
  if (x === Infinity) return y < 0 ? 0 : Infinity;
  if (x === -Infinity) return pow(-0, -y);
  if (y === 0.5) return Math.sqrt(x);
  if (y === -0.5) return 1 / Math.sqrt(x);

  let yi = Math.trunc(Math.abs(y));
  let yf = Math.abs(y) - yi;
  if (yf !== 0 && x < 0) return NaN;
  if (yi >= 9223372036854775808) {
    if (x === -1) return 1;
    return Math.abs(x) < 1 === y > 0 ? 0 : Infinity;
  }

  // The answer is a1 times 2 to the power of ae.
  let a1 = 1;
  let ae = 0;
  if (yf !== 0) {
    if (yf > 0.5) {
      yf--;
      yi++;
    }
    a1 = exp(yf * log(x));
  }
  let [x1, xe] = frexp(x);
  // yi can have more bits than a bitwise operator takes, so it is halved as a number.
  for (let i = yi; i !== 0; i = Math.floor(i / 2)) {
    if (xe < -4096 || 4096 < xe) {
      ae += xe;
      break;
    }
    if (i % 2 === 1) {
      a1 *= x1;
      ae += xe;
    }
    x1 *= x1;
    xe *= 2;
    if (x1 < 0.5) {
      x1 += x1;
      xe--;
    }
  }
  if (y < 0) {
    a1 = 1 / a1;
    ae = -ae;
  }
  return ldexp(a1, ae);
}

/** math.Erfinv, the inverse error function: a rational approximation (Wichura's AS 241). */
export function erfinv(x: number): number {
  if (Number.isNaN(x) || x <= -1 || x >= 1) {
    if (x === -1) return -Infinity;
    if (x === 1) return Infinity;
    return NaN;
  }
  const negative = x < 0;
  if (negative) x = -x;

  let ans: number;
  if (x <= 0.85) {
    const r = 0.180625 - 0.25 * x * x;
    const z1 =
      ((((((8.87094069625455148302e2 * r + 1.1819493347062294404278e4) * r + 2.3782041382114385731252e4) * r + 1.6235862515167575384252e4) * r + 4.8548868893843886794648e3) * r +
        6.9706266534389598238465e2) *
        r +
        4.7072688112383978012285e1) *
        r +
      1.1975323115670912564578;
    const z2 =
      ((((((5.226495278852854561e3 * r + 2.8729085735721942674e4) * r + 3.930789580009271061e4) * r + 2.1213794301586595867e4) * r + 5.3941960214247511077e3) * r + 6.871870074920579083e2) * r +
        4.2313330701600911252e1) *
        r +
      1;
    ans = (x * z1) / z2;
  } else {
    let z1: number;
    let z2: number;
    let r = Math.sqrt(Math.LN2 - log(1 - x));
    if (r <= 5) {
      r -= 1.6;
      z1 =
        ((((((7.7454501427834140764e-4 * r + 2.27238449892691845833e-2) * r + 2.4178072517745061177e-1) * r + 1.27045825245236838258) * r + 3.64784832476320460504) * r + 5.7694972214606914055) *
          r +
          4.6303378461565452959) *
          r +
        1.42343711074968357734;
      z2 =
        ((((((1.4859850019840355905497876e-9 * r + 7.7441459065157709165577218e-4) * r + 2.1494160384252876777097297e-2) * r + 2.0945065210512749128288442e-1) * r +
          9.7547832001787427186894837e-1) *
          r +
          2.3707661626024532365971225) *
          r +
          2.9036514445419946173133295) *
          r +
        1.4142135623730950488016887;
    } else {
      r -= 5;
      z1 =
        ((((((2.01033439929228813265e-7 * r + 2.71155556874348757815e-5) * r + 1.2426609473880784386e-3) * r + 2.6532189526576123093e-2) * r + 2.9656057182850489123e-1) * r +
          1.7848265399172913358) *
          r +
          5.4637849111641143699) *
          r +
        6.6579046435011037772;
      z2 =
        ((((((2.891024605872965461538222e-15 * r + 2.010321207683943062279931e-7) * r + 2.611088405080593625138020e-5) * r + 1.112800997078859844711555e-3) * r +
          2.103693768272068968719679e-2) *
          r +
          1.936480946950659106176712e-1) *
          r +
          8.482908416595164588112026e-1) *
          r +
        1.414213562373095048801689;
    }
    ans = z1 / z2;
  }
  return negative ? -ans : ans;
}
