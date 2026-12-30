import { databaseName, Storage } from "platform/sync/storage.ts";
import { data } from "../data.ts";
import { logId } from "../log/records.ts";

/** Whose database it is when nobody is signed in. */
export const LOCAL = "local";

/**
 * Moves what was logged on this device without an account to the log of a user,
 * to be sent like anything they'd have logged offline. If this is cut short,
 * doing it again is harmless, as edits go by their stamps.
 */
export async function adoptLocal(user: Storage, userId: string): Promise<void> {
  const local = await Storage.open(data, LOCAL);
  const { outbox } = (await local.load())!;
  const [from, to] = [logId(LOCAL), logId(userId)];
  if (outbox.length > 0) await user.addOps(outbox.map((op) => ({ ...op, id: to + op.id.slice(from.length), scope: to })));
  local.close();
  // Tabs that still show it have to follow.
  const channel = new BroadcastChannel(databaseName(data, LOCAL));
  channel.postMessage("adopted");
  channel.close();
  await Storage.delete(data, LOCAL);
}
