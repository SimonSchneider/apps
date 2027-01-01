// Writing balances, with a way to undo it. model/balances.ts records one.
import type { Row, Store } from "platform/sync/store.ts";
import type { Toast } from "platform/ui/toast.tsx";
import type { Book } from "../../model/book.ts";
import { record } from "../../model/balances.ts";
import { balanceId } from "../../model/ids.ts";
import { shortDate } from "../../ui/format.ts";
import { count } from "../../ui/widgets.tsx";
import { balancesOf, moveDate } from "./table.ts";

interface Doing {
  store: Store;
  toast: (toast: Toast) => void;
}

/** Deletes a balance, and offers to bring it back. */
export function clear(app: Doing, balance: Row<"balance">, accountName: string): void {
  app.store.remove(balance);
  app.toast({ text: `The balance of ${accountName} on ${shortDate(balance.date)} is deleted`, action: { label: "Undo", run: () => app.store.restore(balance) } });
}

/** Records several balances of one date at once, as said: "as last time" or "as suggested". Offers to take them back. */
export function recordAll(app: Doing, economyId: string, date: string, balances: readonly { account: string; amount: string }[], as: string): void {
  if (balances.length === 0) return;
  app.store.batch(() => {
    for (const { account, amount } of balances) record(app.store, economyId, account, date, amount);
  });
  const undo = () =>
    app.store.batch(() => {
      for (const { account } of balances) {
        const made = app.store.get("balance", balanceId(account, date));
        if (made) app.store.remove(made);
      }
    });
  app.toast({ text: `Recorded ${count(balances.length, "account")} ${as}`, action: { label: "Undo", run: undo } });
}

/** Deletes every balance of a date, and offers to bring them back. */
export function removeDate(app: Doing, book: Book, date: string): void {
  const removed = balancesOf(book, date);
  if (removed.length === 0) return;
  app.store.batch(() => removed.forEach((balance) => app.store.remove(balance)));
  app.toast({
    text: `${count(removed.length, "balance")} of ${shortDate(date)} ${removed.length === 1 ? "is" : "are"} deleted`,
    action: { label: "Undo", run: () => app.store.batch(() => removed.forEach((balance) => app.store.restore(balance))) },
  });
}

/**
 * Moves every balance of one date to another, as changing a row's date does
 * in pefigo. Returns why it can't be done, or nothing when it was. A balance
 * can't change its date, as its id has the day in it: each is recorded again
 * on the new date and removed from the old.
 */
export function changeDate(app: Doing, book: Book, economyId: string, from: string, to: string): string | undefined {
  const move = moveDate(book, from, to);
  if ("error" in move) return move.error;
  if (from === to || move.moved.length === 0) return undefined;
  const { moved } = move;
  app.store.batch(() => {
    for (const balance of moved) {
      record(app.store, economyId, balance.account!, to, balance.amount);
      app.store.remove(balance);
    }
  });
  const undo = () =>
    app.store.batch(() => {
      for (const balance of moved) {
        const made = app.store.get("balance", balanceId(balance.account!, to));
        if (made) app.store.remove(made);
        app.store.restore(balance);
      }
    });
  app.toast({ text: `Moved ${count(moved.length, "balance")} to ${shortDate(to)}`, action: { label: "Undo", run: undo } });
  return undefined;
}
