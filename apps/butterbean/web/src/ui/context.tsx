import { useEffect } from "preact/hooks";
import type { User } from "../api.ts";
import { myBranches, type Offers } from "../offers/offers.ts";
import type { RegularPrices } from "../offers/regular.ts";
import type { Photos } from "../photos/photos.ts";
import type { Session } from "platform/session.ts";
import type { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { appContext, useChanges } from "platform/ui/hooks.ts";
import type { Toast } from "platform/ui/toast.tsx";

export interface App {
  user: User;
  store: Store;
  offers: Offers;
  regularPrices: RegularPrices;
  photos: Photos;
  status: SyncStatus;
  toast: (toast: Toast) => void;
  signOut: Session["signOut"];
}

export const { AppContext, useApp, useStore } = appContext<App>();

/** The stores' offers, rendering again when there are new ones. */
export function useOffers(): Offers {
  const { offers, store } = useApp();
  useEffect(() => void offers.refresh(myBranches(store)), [offers, store]);
  return useChanges(offers);
}

/** Ordinary prices, rendering again once those of the names are here. */
export function useRegularPrices(names: string[]): RegularPrices {
  const { regularPrices } = useApp();
  useChanges(regularPrices);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let left = 7;
    let pause = 5_000;
    const ask = async () => {
      // The server reads a few a minute, and may have offers to read first.
      if ((await regularPrices.refresh(names)) === 0 || left-- <= 0) return;
      timer = setTimeout(() => void ask(), pause);
      pause *= 2;
    };
    void ask();
    return () => {
      left = 0;
      clearTimeout(timer);
    };
  }, [regularPrices, names.join("\n")]);
  return regularPrices;
}
