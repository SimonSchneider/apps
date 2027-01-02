import type { User } from "../api.ts";
import type { Session } from "platform/session.ts";
import type { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { appContext } from "platform/ui/hooks.ts";
import type { Toast } from "platform/ui/toast.tsx";
import type { Uploads } from "platform/uploads/uploads.ts";

export interface App {
  /** Missing until someone signs in. Until then, everything stays on this device. */
  user: User | undefined;
  store: Store;
  /** The photos on this device, and those on their way. */
  uploads: Uploads;
  /** "local" is without an account. */
  status: SyncStatus | "local";
  toast: (toast: Toast) => void;
  signOut: Session["signOut"];
}

export const { AppContext, useApp, useStore } = appContext<App>();
