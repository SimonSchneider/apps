// Stamps that aren't the clock's. A stamp says when a field was written, and the
// later one wins: 12 hex digits of milliseconds, 4 of a counter, a dash and 8
// characters for the device (web/platform/sync/clock.ts). It is also the id of
// an edit, on the device and when it's sent.
import { hash36 } from "./hash.ts";

/**
 * The stamp of the edit that makes an economy. It is before every other time,
 * because edits are sent in the order of their stamps and the server has to
 * know an economy before anything in it, whatever time the edits in it have.
 */
export function creationStamp(economyId: string): string {
  return `${"0".repeat(16)}-${hash36(economyId)}`;
}
