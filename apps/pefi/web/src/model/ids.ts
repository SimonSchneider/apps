// The ids of pefi's entities. These rules are permanent: stored data and other
// devices depend on every one of them.
//
//   - An id matches ^[A-Za-z0-9_-]{8,64}$ and is unique in the whole database,
//     across economies and users. What is made here gets the store's random id.
//   - What came from pefigo is <prefix>-<old id>. The prefix is the economy's id,
//     a UUID, as 16 bytes in base64url: 22 characters. So two economies can
//     import the same export, and within one economy the ids sort as pefigo's do,
//     which is how pefigo decides between entries of the same day.
//   - A balance is b<day>-<account id>, so an account has at most one a day, the
//     same on every device. The day is days since 1970 in base 36.
//   - A rate is <prefix>_<currency>, one per economy and currency.
//   - In a file of pefigo's format, what was made here is pefi-<its id in 22
//     characters>: 27 in all, which pefigo's own ids never are. The 22 sort as
//     the ids do, so that where the order of two ids decides something, it
//     decides the same in a copy. Another economy has it as <prefix>-pefi-<…>,
//     and its own has it back as it is.
import { dayOf, type Day } from "../calc/day.ts";
import { hash32 } from "./hash.ts";

/** What the server takes as an id. */
export const VALID_ID = /^[A-Za-z0-9_-]{8,64}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An id of pefigo that can be kept. Its own are 15 or 32 characters, and the longest that fits after a prefix is 41. */
const OLD_ID = /^[A-Za-z0-9_-]{1,32}$/;

const PREFIX_LENGTH = 22;

/**
 * What the ids of everything that came from pefigo into an economy start with:
 * the 16 bytes of the economy's id in base64url. An id that isn't a UUID in
 * lower case, which the app never makes, gives 16 bytes hashed from it.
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

/** An import asks for the same one thousands of times. */
let last: { id: string; prefix: string } | undefined;

function hashed(text: string): number[] {
  return [0, 1, 2, 3].flatMap((seed) => {
    const h = hash32(text, seed);
    return [h >>> 24, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff];
  });
}

/** The id here of what has the id oldId in pefigo, or undefined if that id can't be kept. */
export function importedId(economyId: string, oldId: string): string | undefined {
  return OLD_ID.test(oldId) ? `${prefixOf(economyId)}-${oldId}` : undefined;
}

/** The id in pefigo of something that came from there into this economy, or undefined if it was made here. */
export function oldIdOf(economyId: string, id: string): string | undefined {
  return id.startsWith(`${prefixOf(economyId)}-`) ? id.slice(PREFIX_LENGTH + 1) : undefined;
}

const MADE = /^pefi-([A-Za-z0-9_-]{22})$/;

/** What a file of pefigo's format calls something that was made here, or undefined if its id isn't the store's random one. */
export function madeOldId(id: string): string | undefined {
  return UUID.test(id) ? `pefi-${inOrder(id)}` : undefined;
}

/** The 64 characters that an id can have, in the order that texts are compared in. */
const SORTED = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";

/**
 * The 128 bits of a UUID, six to a character and the first ones first: 22
 * characters, which sort as the UUIDs do. This is not the prefix's base64url,
 * whose characters are in another order.
 */
function inOrder(uuid: string): string {
  const bits = [...uuid.replaceAll("-", "")].map((hex) => parseInt(hex, 16).toString(2).padStart(4, "0")).join("") + "0000";
  return bits.match(/.{6}/g)!.map((six) => SORTED[parseInt(six, 2)]).join("");
}

/** What a file of pefigo's format calls something of an economy: its id in pefigo, or the one that says it was made here. */
export function fileIdOf(economyId: string, id: string): string {
  return oldIdOf(economyId, id) ?? madeOldId(id) ?? id;
}

/**
 * The id that something was made with, from what a file calls it, or undefined
 * if the file doesn't call it that way. Only the economy it was made in may
 * have it under that id: everywhere else it is imported like any other.
 */
export function madeIdOf(oldId: string): string | undefined {
  const text = MADE.exec(oldId)?.[1];
  if (text === undefined) return undefined;
  const bits = [...text].map((character) => SORTED.indexOf(character).toString(2).padStart(6, "0")).join("");
  const hex = bits.slice(0, 128).match(/.{4}/g)!.map((four) => parseInt(four, 2).toString(16)).join("");
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  // One id has one name: the last character has bits to spare.
  return madeOldId(id) === oldId ? id : undefined;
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
