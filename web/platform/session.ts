// Who uses the app on this device, and their data for as long as it's open.
import { useEffect, useState } from "preact/hooks";
import { api, type User } from "./api.ts";
import { app } from "./app.ts";
import { LiveSync } from "./sync/live.ts";
import { adoptLocal, LOCAL } from "./sync/local.ts";
import type { Op } from "./sync/protocol.ts";
import { databaseName, Storage } from "./sync/storage.ts";
import { Store } from "./sync/store.ts";
import type { SyncStatus } from "./sync/syncer.ts";
import { showToast } from "./ui/toast.tsx";

// Who last signed in on this device. It says which on-device database to open,
// so the app can start without asking the server.
const key = () => `${app.id}.user`;

export function savedUser(): User | undefined {
  try {
    const user = JSON.parse(localStorage.getItem(key()) ?? "null");
    return typeof user?.id === "string" ? user : undefined;
  } catch {
    return undefined;
  }
}

export const saveUser = (user: User): void => localStorage.setItem(key(), JSON.stringify(user));

// What to say once the app has started again in this tab: signing out ends by
// loading the start screen, which would otherwise appear without a word.
const said = () => `${app.id}.said`;

/** Takes what the page before this one left to say, if anything. */
export function takeSaid(): string | undefined {
  try {
    const text = sessionStorage.getItem(said()) ?? undefined;
    sessionStorage.removeItem(said());
    return text;
  } catch {
    return undefined; // a browser that keeps nothing
  }
}

export interface SessionOptions {
  /** Returns what turns edits that were made before anyone signed in into the user's. False if nothing can be made before that. */
  adopt?: ((user: string) => (op: Op) => Op) | false;
  /** Comes before the data is opened. */
  prepare?: (owner: string) => Promise<void>;
  /** Deletes what else the app keeps about a user on the device, once they sign out. */
  forget?: (user: string) => void | Promise<void>;
}

/** Everything that lives as long as the app is open for one user, or for nobody in particular. */
export interface Session {
  user: User | undefined;
  /** Whose the database on the device is. */
  owner: string;
  storage: Storage;
  store: Store;
  live: LiveSync | undefined;
  /** For whoever wants to know, besides useStatus. */
  onSynced: () => void;
  /** Takes everything off the device, once the server did its part: signing out, unless it says otherwise. done is what the start screen then says. */
  signOut: (first?: () => Promise<void>, done?: string) => Promise<void>;
  onStatus: (status: SyncStatus) => void;
}

/** Opens the on-device data, and syncs it if someone is signed in. Works offline. */
export async function openSession(user: User | undefined, options: SessionOptions = {}): Promise<Session> {
  const { data, texts } = app;
  const owner = user?.id ?? LOCAL;
  const storage = await Storage.open(data, owner);
  if (user && options.adopt !== false) await adoptLocal(data, storage, options.adopt?.(user.id));
  await options.prepare?.(owner);
  const channel = new BroadcastChannel(databaseName(data, owner));
  const store = await Store.open(owner, storage, channel);
  const live =
    user &&
    new LiveSync(
      {
        store,
        transport: api,
        eventsUrl: "/api/events",
        onStatus: (status) => {
          session.onStatus(status);
          if (status === "synced") session.onSynced();
        },
        onRejected: (r) => showToast({ text: texts.rejected(r.length) }),
        onWrongUser: () => void switchUser(),
      },
      channel,
    );
  const session: Session = { user, owner, storage, store, live, onStatus: () => {}, onSynced: () => {}, signOut };
  store.onSaveError = () => showToast({ text: texts.saveFailed });
  channel.addEventListener("message", (e) => {
    if (e.data === "signed out" || e.data === "adopted") location.reload();
    // LiveSync does this when there is one.
    else if (e.data === "changed" && !live) void store.reload();
  });
  return session;

  async function signOut(first = api.logout, done = texts.account.leave.done): Promise<void> {
    if (!user) return;
    // A sync meanwhile may find that the session has ended. They know, and it isn't done yet.
    const { onStatus } = session;
    session.onStatus = () => {};
    try {
      await first();
    } catch (err) {
      session.onStatus = onStatus;
      throw err;
    }
    localStorage.removeItem(key());
    channel.postMessage("signed out");
    storage.close();
    await Promise.all([Storage.delete(data, user.id), options.forget?.(user.id)]);
    try {
      sessionStorage.setItem(said(), done);
    } catch {
      // It goes unsaid.
    }
    location.href = "/";
  }
}

/** Someone else signed in. Starts over with their data. */
async function switchUser(): Promise<void> {
  saveUser(await api.me());
  location.reload();
}

/** Starts syncing once the app is on screen, and says how it goes. "local" is without an account. */
export function useStatus(session: Session): SyncStatus | "local" {
  const [status, setStatus] = useState<SyncStatus | "local">(session.user ? "syncing" : "local");
  useEffect(() => {
    session.onStatus = setStatus;
    session.live?.start();
  }, [session]);
  return status;
}
