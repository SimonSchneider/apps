// The ids of pefi's entities. These rules are permanent: stored data and other
// devices depend on every one of them.
//
//   - An id matches ^[A-Za-z0-9_-]{8,64}$ and is unique in the whole database,
//     across economies and users. What is made here gets the store's random id.
//   - A balance is b<day>-<account id>, so an account has at most one a day, the
//     same on every device. The day is days since 1970 in base 36.
//   - A rate is <prefix>_<currency>, one per economy and currency. The prefix
//     is the economy's id, a UUID, as 16 bytes in base64url: 22 characters.
//   - What was brought over from pefigo, the app that pefi replaced, is
//     <prefix>-<its id there>. Nothing is made that way anymore, and nothing
//     reads an id for it. Where two entries are the same in everything else,
//     the order of their ids decides (model/book.ts), so these keep deciding
//     as they did there.
import { dayOf, type Day } from "../calc/day.ts";
import { hash32 } from "./hash.ts";

/** What the server takes as an id. */
export const VALID_ID = /^[A-Za-z0-9_-]{8,64}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * An economy's id in 22 characters, which the ids of its rates start with: its
 * 16 bytes in base64url. An id that isn't a UUID in lower case, which the app
 * never makes, gives 16 bytes hashed from it.
 */
export function prefixOf(economyId: string): string {
  if (economyId === last?.id) return last.prefix;
  const prefix = UUID.test(economyId) ? packed(economyId) : base64url(hashed(economyId));
  last = { id: economyId, prefix };
  return prefix;
}

const base64url = (bytes: number[]): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** The 16 bytes of a UUID in base64url: 22 characters. */
const packed = (uuid: string): string => base64url(uuid.replaceAll("-", "").match(/../g)!.map((hex) => parseInt(hex, 16)));

/** Opening a file asks for the same one many times. */
let last: { id: string; prefix: string } | undefined;

function hashed(text: string): number[] {
  return [0, 1, 2, 3].flatMap((seed) => {
    const h = hash32(text, seed);
    return [h >>> 24, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff];
  });
}

/**
 * The id of an account's balance on a date (YYYY-MM-DD) or a day. The day has
 * at least 4 characters, which is enough until the year 6568. A day before 1970
 * has a "-" before them.
 */
export function balanceId(accountId: string, date: string | Day): string {
  const day = typeof date === "string" ? dayOf(date) : date;
  if (!Number.isInteger(day)) throw new Error(`not a day: ${date}`);
  const id = `b${day < 0 ? "-" : ""}${Math.abs(day).toString(36).padStart(4, "0")}-${accountId}`;
  if (!VALID_ID.test(id)) throw new Error(`no balance can have the id ${id}`);
  return id;
}

/** The id of what a currency costs in an economy. */
export function rateId(economyId: string, currency: string): string {
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`not a currency: ${currency}`);
  return `${prefixOf(economyId)}_${currency}`;
}
