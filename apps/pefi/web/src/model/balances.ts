// Recording a balance. Its id follows from its account and its day (ids.ts), so
// two devices that record the same day make the same one.
import type { Store } from "platform/sync/store.ts";
import { balanceId } from "./ids.ts";

/** Records what an account held on a date: a new balance, or another amount for the one that is there. */
export function record(store: Store, economyId: string, accountId: string, date: string, amount: string): void {
  const id = balanceId(accountId, date);
  const known = store.get("balance", id);
  if (known) {
    if (known.amount !== amount) store.update(known, { amount });
  } else store.put("balance", id, economyId, { account: accountId, date, amount });
}
