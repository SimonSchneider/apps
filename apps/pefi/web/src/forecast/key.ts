// What a forecast was worked out from, as a short text: the key it is shared
// and kept by. Two jobs have the same key when they give the same forecast.
//
// The key covers all that goes into a forecast: every row of the economy, the
// day, the tax answers on the device, what is asked for, and the version of
// the calculations. It is a hash of their content, and nothing like a counter
// of changes, so that it is the same again after the app was closed.
//
// A Book and the tax answers are never changed, only replaced, so each is
// hashed once. For a household of 2,000 rows that takes some 4 ms (test
// forecast-key.test.ts measures it), once after an edit. The rest is a few
// short texts.
import type { PlainGiven } from "../calc/plans/index.ts";
import type { Book } from "../model/book.ts";
import { hash36 } from "../model/hash.ts";
import type { Asked } from "./job.ts";

/** 82 bits of a text, as 16 characters. */
const digest = (text: string): string => hash36(text, 0x5eed) + hash36(text, 0xca5e);

const hashed = new WeakMap<object, string>();

/** The digest of something that is never changed, worked out once. */
function digestOf(value: object): string {
  let known = hashed.get(value);
  if (known === undefined) hashed.set(value, (known = digest(JSON.stringify(value))));
  return known;
}

/** A value as text that doesn't depend on the order its fields were written in. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) => (v !== null && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
}

/**
 * The key of a forecast. `version` says which calculations work it out: the
 * name of the worker's script, which has a hash of its code, so that a new
 * version of the engine doesn't answer with an old one's forecast.
 */
export function forecastKey(made: { book: Book; given: PlainGiven }, asked: Asked, version: string): string {
  const parts = [version, digestOf(made.book), digestOf(made.given.tax), String(made.given.today), canonical({ rates: made.given.rates, ways: made.given.ways, params: asked.params, band: asked.band })];
  return digest(parts.join("\n"));
}
