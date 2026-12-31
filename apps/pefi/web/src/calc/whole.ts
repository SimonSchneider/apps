/**
 * Whole numbers as a field takes them, such as how many samples a forecast
 * runs: 5000, 5k or 2m.
 */
import { parseInt64, trimSpace, wrapInt64 } from "./gonum.ts";

/** Reads a field that may be left empty, or have only spaces: undefined then, which is "not given" and not 0. */
export function optional<T>(parse: (text: string) => T): (text: string) => T | undefined {
  return (text) => (trimSpace(text) === "" ? undefined : parse(text));
}

/** A whole number with an optional k or m at the end, for thousands and millions. Throws for anything else, spaces around it too. */
export function parseHumanNumber(text: string): number {
  const last = text.at(-1);
  const times = last === "k" || last === "K" ? 1000n : last === "m" || last === "M" ? 1_000_000n : 1n;
  const digits = times === 1n ? text : text.slice(0, -1);
  // No digits are 0 in pefigo, so k alone is 0.
  const n = digits === "" ? 0n : parseInt64(digits);
  if (n === null) throw new Error(`"${text}" is not a whole number, such as 5000 or 5k`);
  // pefigo counts in 64 bits: a number that is too large with its k or m wraps around.
  return Number(wrapInt64(n * times));
}
