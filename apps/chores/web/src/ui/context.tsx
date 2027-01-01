import type { User } from "../api.ts";
import type { Session } from "platform/session.ts";
import type { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { appContext } from "platform/ui/hooks.ts";
import type { Toast } from "platform/ui/toast.tsx";

export interface App {
  /** Missing until someone signs in. Until then, everything stays on this device. */
  user: User | undefined;
  store: Store;
  /** "local" is without an account. */
  status: SyncStatus | "local";
  /** Shows a message in place of the one that is there, or takes that one away. */
  toast: (toast: Toast | undefined) => void;
  signOut: Session["signOut"];
}

export const { AppContext, useApp, useStore } = appContext<App>();
