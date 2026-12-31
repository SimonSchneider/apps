// The accounts that someone keeps out of the check-in, such as one that is
// closed. It is kept on the device and not in the economy: an account has no
// field for it, and what one person doesn't record another may.
import { useState } from "preact/hooks";

const key = (economyId: string): string => `pefi.hidden.${economyId}`;

export function readHidden(economyId: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key(economyId)) ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

/** The hidden accounts of an economy, and a way to hide one or show it again. */
export function useHidden(economyId: string): [ReadonlySet<string>, (accountId: string, hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => readHidden(economyId));
  const set = (accountId: string, hide: boolean) => {
    const next = new Set(readHidden(economyId));
    if (hide) next.add(accountId);
    else next.delete(accountId);
    localStorage.setItem(key(economyId), JSON.stringify([...next]));
    setHidden(next);
  };
  return [hidden, set];
}
