import type { Session } from "platform/session.ts";
import type { User } from "../api.ts";
import type { Row, Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { appContext } from "platform/ui/hooks.ts";
import type { Toast } from "platform/ui/toast.tsx";

export interface App {
  /** Missing until someone signs in. Until then, everything stays on this device. */
  user: User | undefined;
  store: Store;
  /** "local" is without an account. */
  status: SyncStatus | "local";
  /** The economy that is open. Missing until there is one. */
  economy: Row<"economy"> | undefined;
  /** Whether the first sync is still under way, so that the account may have an economy that isn't here yet. */
  looking: boolean;
  /** Opens another economy, on this device. */
  open: (economyId: string) => void;
  toast: (toast: Toast) => void;
  signOut: Session["signOut"];
}

export const { AppContext, useApp, useStore } = appContext<App>();

/**
 * The Default Currency of the economy that is open, which every amount on a
 * screen is in. Nothing for kronor, which is what an amount is without one.
 */
export function useCurrency(): string | undefined {
  return useApp().economy?.currency || undefined;
}
