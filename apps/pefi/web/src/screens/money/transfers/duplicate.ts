// Duplicating a Transfer Template, as pefigo's DuplicateTransferTemplate: a
// copy of it with a copy of each of its Ends, each in the same Event, so that
// the copy ends wherever the original does.
import type { Row, Store } from "platform/sync/store.ts";
import type { Types } from "../../../schema.gen.ts";

export interface Copy {
  transfer: Partial<Types["transfer"]>;
  /** Without the transfer they end, which is the copy once it is made. */
  ends: Partial<Types["transferEnd"]>[];
}

/**
 * The fields of a copy. `order` isn't copied: it is the place of the original
 * among those that pefigo stored in the same moment, and the copy was made
 * here, now. Neither is `importedAt`, as the copy didn't come from pefigo.
 */
export function copyOf(transfer: Row<"transfer">, ends: readonly Row<"transferEnd">[], now: number): Copy {
  const { name, from, to, amountType, amount, percent, priority, recurrence, onceOffset, start, startOffset, disabled, noCashflow, category, event } = transfer;
  return {
    transfer: { name, from, to, amountType, amount, percent, priority, recurrence, onceOffset, start, startOffset, disabled, noCashflow, category, event, createdAt: now },
    ends: ends.filter((end) => end.transfer === transfer.id).map((end) => ({ date: end.date, offset: end.offset, event: end.event, createdAt: now })),
  };
}

/** Makes the copy, as one edit, and gives its id. */
export function duplicate(store: Store, transfer: Row<"transfer">, ends: readonly Row<"transferEnd">[]): string {
  const copy = copyOf(transfer, ends, Date.now());
  let id = "";
  store.batch(() => {
    id = store.create("transfer", transfer.scope, copy.transfer);
    for (const end of copy.ends) store.create("transferEnd", transfer.scope, { ...end, transfer: id });
  });
  return id;
}
