// Stamps that aren't the clock's. A stamp says when a field was written, and the
// later one wins: 12 hex digits of milliseconds, 4 of a counter, a dash and 8
// characters for the device (web/platform/sync/clock.ts). It is also the id of
// an edit, on the device and when it's sent.
import { hash32, hash36 } from "./hash.ts";

/** Stamps have 12 hex digits for the time. */
export const LATEST = 2 ** 48 - 1;

/**
 * The stamp of what an export of pefigo says about one entity.
 *
 * Its time is the export's, so the last write per field decides: a later export
 * wins over an earlier one and over what was changed here before it was made,
 * and loses to what was changed here since. The rest follows from what the edit
 * says, which is the entity's id and the values (model/import.ts), where the
 * clock would have a counter and the device. So importing the same export
 * twice, or on two devices, makes the very same edits, which the outbox and the
 * server take once. Two files of the same moment that say different things
 * about an entity give two edits, and every device agrees on which one wins.
 * And each entity of an export has a stamp of its own, which an edit needs: 57
 * bits of the hash keep them apart.
 *
 * salt is for the one in a billion imports where two edits still get the same.
 */
export function importStamp(exportedAt: number, says: string, salt = 0): string {
  if (!Number.isInteger(exportedAt) || exportedAt < 0 || exportedAt > LATEST) throw new Error(`not a time for a stamp: ${exportedAt}`);
  const counter = hash32(says, 2 + 3 * salt) & 0xffff;
  return `${exportedAt.toString(16).padStart(12, "0")}${counter.toString(16).padStart(4, "0")}-${hash36(says, 3 + 3 * salt)}`;
}

/**
 * The stamp of what an import takes to be so although the export says nothing
 * about it (`assumed` in model/pefigo.ts), such as that a Transfer Template
 * with Matkort in its name is left out of the Cashflows.
 *
 * Its time is the very first, so it is written only where nobody has decided:
 * every edit that was made here, at any time, is later and wins, and no later
 * import brings the assumption back. Like importStamp, the rest follows from
 * what the edit says, so that every device makes the very same edit. Its
 * counter is never 0, which keeps it after the edit that makes the economy.
 */
export function assumedStamp(says: string, salt = 0): string {
  const counter = 1 + (hash32(says, 5 + 3 * salt) % 0xffff);
  return `${"0".repeat(12)}${counter.toString(16).padStart(4, "0")}-${hash36(says, 6 + 3 * salt)}`;
}

/**
 * The stamp of the edit that makes an economy. It is before every other time,
 * because edits are sent in the order of their stamps and the server has to
 * know an economy before anything in it, also what was imported with the time
 * of an old export.
 */
export function creationStamp(economyId: string): string {
  return `${"0".repeat(16)}-${hash36(economyId)}`;
}
