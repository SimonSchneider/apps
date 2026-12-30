import { createContext, type ComponentChildren } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import type { User } from "../api.ts";
import type { Log } from "../log/log.ts";
import type { Training } from "../training.ts";

export interface Toast {
  text: string;
  undo?: (() => void) | undefined;
}

export interface App {
  /** Missing until someone signs in. Until then, everything stays on this device. */
  user: User | undefined;
  store: Store;
  log: Log;
  training: Training;
  /** A short message. One that offers to undo something stays longer. */
  toast: (text: string, undo?: () => void) => void;
  /** Shows a dialog, or closes the one that's open. */
  show: (dialog?: ComponentChildren) => void;
  signOut: () => Promise<void>;
}

export const AppContext = createContext<App | undefined>(undefined);

/** "local" is without an account. Apart from the rest, as it changes with every sync. */
export const StatusContext = createContext<SyncStatus | "local">("local");

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp outside the app");
  return app;
}

/** The store, rendering again whenever anything in it changes. */
export function useStore(): Store {
  const { store } = useApp();
  const [, render] = useState(0);
  const { version } = store;
  useEffect(() => {
    // It may have changed since the first render, as effects run a bit later.
    if (store.version !== version) render((n) => n + 1);
    return store.subscribe(() => render((n) => n + 1));
  }, [store]);
  return store;
}

/** The log and the workout that's going on, rendering again whenever they change. */
export function useTraining(): Training {
  useStore();
  const { training } = useApp();
  const [, render] = useState(0);
  useEffect(() => training.subscribe(() => render((n) => n + 1)), [training]);
  return training;
}
