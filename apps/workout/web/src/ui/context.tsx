import { createContext, type ComponentChildren } from "preact";
import type { Session } from "platform/session.ts";
import type { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { appContext, useChanges } from "platform/ui/hooks.ts";
import type { User } from "../api.ts";
import type { Health } from "../health.ts";
import type { Log } from "../log/log.ts";
import type { Training } from "../training.ts";

export interface App {
  /** Missing until someone signs in. Until then, everything stays on this device. */
  user: User | undefined;
  store: Store;
  log: Log;
  training: Training;
  /** Saving workouts to Apple Health. Only the app for iPhone has it. */
  health: Health | undefined;
  /** A short message. One that offers to undo something stays longer. */
  toast: (text: string, undo?: () => void) => void;
  /** Shows a dialog, or closes the one that's open. */
  show: (dialog?: ComponentChildren) => void;
  signOut: Session["signOut"];
}

export const { AppContext, useApp, useStore } = appContext<App>();

/** "local" is without an account. Apart from the rest, as it changes with every sync. */
export const StatusContext = createContext<SyncStatus | "local">("local");

/** The log and the workout that's going on, rendering again whenever they change. */
export function useTraining(): Training {
  useStore();
  return useChanges(useApp().training);
}
