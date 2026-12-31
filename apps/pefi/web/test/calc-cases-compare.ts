// Compares what pefi works out with what pefigo answered.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** A number of a case: JSON has no NaN or infinity, so those are written as texts. */
function number(value: Json): Json {
  return value === "NaN" ? NaN : value === "Infinity" ? Infinity : value === "-Infinity" ? -Infinity : value;
}

export interface Compared {
  /** How many numbers, texts and other single values were compared. */
  values: number;
  /** Where they differ, each as a path and the two values. */
  differences: string[];
}

/**
 * Whether got is want, value for value. Numbers must be the same number to
 * the last bit: Object.is, so that -0 isn't 0. within lets the numbers
 * under it differ by that share of their size, for forecast points.
 */
export function compare(got: Json, want: Json, path: string, into: Compared, within = 0): void {
  if (Array.isArray(want)) {
    if (!Array.isArray(got)) return void into.differences.push(`${path}: not a list, want ${want.length} entries`);
    if (got.length !== want.length) into.differences.push(`${path}: ${got.length} entries, want ${want.length}`);
    for (let i = 0; i < Math.min(got.length, want.length); i++) compare(got[i], want[i], `${path}[${i}]`, into, within);
    return;
  }
  if (want !== null && typeof want === "object") {
    if (got === null || typeof got !== "object" || Array.isArray(got)) return void into.differences.push(`${path}: ${JSON.stringify(got)}, want an object`);
    for (const key of Object.keys(want)) {
      if (!Object.hasOwn(got, key) || got[key] === undefined) into.differences.push(`${path}.${key}: missing, want ${JSON.stringify(want[key])?.slice(0, 80)}`);
      else compare(got[key], want[key], `${path}.${key}`, into, within);
    }
    for (const key of Object.keys(got)) if (!Object.hasOwn(want, key) && got[key] !== undefined) into.differences.push(`${path}.${key}: ${JSON.stringify(got[key])?.slice(0, 80)}, want nothing`);
    return;
  }
  into.values++;
  const wanted = number(want);
  if (Object.is(got, wanted)) return;
  if (within > 0 && typeof got === "number" && typeof wanted === "number" && Math.abs(got - wanted) <= within * Math.max(Math.abs(got), Math.abs(wanted))) return;
  into.differences.push(`${path}: ${typeof got === "number" ? String(got) : JSON.stringify(got)}, want ${typeof wanted === "number" ? String(wanted) : JSON.stringify(wanted)}`);
}

/** Whether a part of expect is pefigo's error. */
export const failed = (want: Json): boolean => want !== null && typeof want === "object" && !Array.isArray(want) && Object.keys(want).length === 1 && typeof want.error === "string";

const ERRORS = new Set(["segments_error", "charge_error"]);

/**
 * What pefigo answered with the words of its errors taken out: pefi's words
 * are its own, so only that there is an error is compared. An Unplanned
 * payment's reason is an error's words too, unless it is one of the two kinds.
 */
export function wordless(want: Json, key = ""): Json {
  if (typeof want === "string") {
    if (ERRORS.has(key) && want !== "") return "an error";
    if (key === "reason" && want !== "account" && want !== "event") return "an error";
    return want;
  }
  if (Array.isArray(want)) return want.map((entry) => wordless(entry, key));
  if (want !== null && typeof want === "object") return Object.fromEntries(Object.entries(want).map(([k, v]) => [k, wordless(v, k)]));
  return want;
}
