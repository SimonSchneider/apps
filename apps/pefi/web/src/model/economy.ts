// An economy is someone's finances: the root that everything else is in, and
// what is shared. Nearly everyone has exactly one.
import type { Fields, Op } from "platform/sync/protocol.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { creationStamp } from "./stamps.ts";

/** Every economy the user can see: the oldest first, which is usually their own. */
export function economies(store: Store): Row<"economy">[] {
  return store.all("economy").sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1));
}

/** The economy to show: the one that was chosen on this device, if it's still there, and else the first. */
export function openEconomy(store: Store, chosen: string | undefined): Row<"economy"> | undefined {
  return (chosen ? store.get("economy", chosen) : undefined) ?? economies(store)[0];
}

/**
 * The edit that makes an economy. It isn't made with the store's createRoot,
 * whose edit has the time of the clock: see creationStamp.
 */
export function creation(id: string, name: string, now = Date.now()): Op {
  const fields: Fields = { name, createdAt: now };
  return { type: "economy", id, scope: id, fields, create: true, stamp: creationStamp(id) };
}

/** Makes an empty economy and returns its id. */
export function createEconomy(store: Store, name: string): string {
  const id = crypto.randomUUID();
  store.apply([creation(id, name)]);
  return id;
}
