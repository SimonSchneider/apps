import { useEffect, useState } from "preact/hooks";
import { api, type Sharing } from "../api.ts";
import { errorMessage } from "../errors.ts";
import type { Role } from "../sync/protocol.ts";
import type { Store } from "../sync/store.ts";
import type { SyncStatus } from "../sync/syncer.ts";
import { showToast } from "./toast.tsx";

/** Who has access to something, for the screen where they manage that. S is for servers that say more about it. */
export function useSharing<S extends Sharing>(id: string, store: Store, status: SyncStatus | "local") {
  /** Missing until it's known. */
  const [info, setInfo] = useState<S>();
  /** Why it isn't known, or may be outdated. */
  const [error, setError] = useState<string>();
  /** An invitation that was just made. */
  const [link, setLink] = useState<string>();
  const scope = store.scope(id)!;

  const load = (signal?: AbortSignal) =>
    api.sharing(id, signal).then(
      (i) => {
        setInfo(i as S);
        setError(undefined);
      },
      (err) => signal?.aborted || setError(errorMessage(err)),
    );
  // The cursor moves with every sync, so this follows changes made elsewhere.
  // A cursor of 0 means the server hasn't heard of this scope yet.
  useEffect(() => {
    if (scope.cursor > 0) {
      // Without this, the server would be asked for something just deleted here.
      const closed = new AbortController();
      void load(closed.signal);
      return () => closed.abort();
    }
    if (status === "offline" || status === "signedOut") setError(errorMessage(undefined));
  }, [scope.cursor, scope.members, scope.households.join(), scope.role, status]);

  /** Tells the user if it fails. Returns whether it worked. */
  const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      return true;
    } catch (err) {
      showToast({ text: errorMessage(err) });
      return false;
    }
  };
  const change = (work: () => Promise<unknown>) => attempt(() => work().then(() => load()));
  return {
    /** What it's about, with the user's role in it. */
    scope,
    status,
    info,
    error,
    link,
    load,
    attempt,
    setRole: (member: string, role: Role) => change(() => api.setMemberRole(id, member, role)),
    remove: (member: string) => change(() => api.removeMember(id, member)),
    cancelInvite: (invite: string) => change(() => api.deleteInvite(id, invite)),
    /** Makes a link, and opens the phone's own way to send it. */
    invite: (role: Role, title: string) =>
      attempt(async () => {
        const { token } = await api.createInvite(id, role);
        const url = `${location.origin}/invite/${token}`;
        setLink(url);
        void load();
        if ("share" in navigator) await navigator.share({ title, url }).catch(() => {});
      }),
  };
}
