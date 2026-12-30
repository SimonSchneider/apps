import type { AppData } from "../schema.ts";
import type { Op } from "./protocol.ts";
import { databaseName, Storage } from "./storage.ts";

/** Whose database it is when nobody is signed in. */
export const LOCAL = "local";

/**
 * Moves what was made on this device without an account to that of a user, to
 * be sent like anything they'd have made offline. If this is cut short, doing
 * it again is harmless, as edits go by their stamps.
 */
export async function adoptLocal(data: AppData, to: Storage, adopt = (op: Op) => op): Promise<void> {
  const local = await Storage.open(data, LOCAL);
  const { outbox } = (await local.load())!;
  if (outbox.length > 0) await to.addOps(outbox.map(adopt));
  local.close();
  // Tabs that still show it have to follow.
  const channel = new BroadcastChannel(databaseName(data, LOCAL));
  channel.postMessage("adopted");
  channel.close();
  await Storage.delete(data, LOCAL);
}
