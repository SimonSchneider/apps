/**
 * The days on which an account's balance has to be up to date. Between two of
 * them nothing reads or changes the balance but its own growth, so a forecast
 * that follows futures can work those days' growth out at once (see
 * Kernels.leap).
 */
import { parts } from "../day.ts";
import { activeOn, byStart } from "../growth.ts";
import type { Day } from "../day.ts";
import type { ForecastInput, TransferInput } from "./types.ts";

/**
 * For each account, in the input's order, and each day from the start: 1 when
 * the account's growth up to and including that day has to be in its balance
 * once the day's growth is done.
 */
export function dueDays(input: ForecastInput, transfers: readonly TransferInput[], charged: readonly (readonly number[] | undefined)[], reportIndex: Int32Array, matcher: (pattern: string) => (day: Day) => boolean): Uint8Array[] {
  const { start, accounts } = input;
  const length = charged.length;
  const indexOf = new Map(accounts.map((account, i) => [account.id, i]));
  const due = accounts.map(() => new Uint8Array(length));
  if (length === 0) return due;
  const mark = (id: string, offset: number) => {
    const index = indexOf.get(id);
    if (index !== undefined && offset >= 0 && offset < length) due[index]![offset] = 1;
  };

  accounts.forEach((account, a) => {
    const days = due[a]!;
    // The last day, so that the accounts end up to date, and every reported day.
    days[length - 1] = 1;
    for (let d = 0; d < length; d++) if (reportIndex[d]! >= 0) days[d] = 1;

    // The day before another growth model applies, or none.
    if (account.growth?.kind === "models") {
      const models = byStart(account.growth.models);
      let today = activeOn(models, start);
      for (let d = 0; d + 1 < length; d++) {
        const tomorrow = activeOn(models, start + d + 1);
        if (tomorrow !== today) days[d] = 1;
        today = tomorrow;
      }
    }

    // The days growth is paid out, for the account and for the one it is paid to.
    if (account.cashFlow !== undefined) {
      const paid = matcher(account.cashFlow.frequency);
      for (let d = 0; d < length; d++) {
        if (!paid(start + d)) continue;
        days[d] = 1;
        mark(account.cashFlow.destinationId, d);
      }
    }

    if (account.tax?.kind === "custom") {
      // A tax model of any other kind may look at every day.
      days.fill(1);
    } else if (account.tax?.kind === "isk") {
      // An ISK is taxed on 1 January, on what it held where one quarter turns into the next.
      for (let d = 0; d < length; d++) {
        const { month, day } = parts(start + d);
        if (month === 1 && day === 1) days[d] = 1;
        // The day before a quarter's first day: what it ends with is what the quarter starts with, and for pefigo what the one before ended with.
        if (day === 1 && month % 3 === 1 && d > 0) days[d - 1] = 1;
      }
    }

    // The days a Startup Share account moves money, for the account that pays or is paid.
    if (account.growth?.kind === "startup") {
      for (const change of account.growth.shareChanges) mark(change.cashAccountId, change.day - start);
      for (const option of account.growth.options) mark(option.sourceAccountId, option.day - start);
    }
  });

  // The day before a transfer takes from an account or pays into it. For a taxed account also the day itself: the tax counts deposits.
  charged.forEach((indexes, d) => {
    if (indexes === undefined) return;
    for (const index of indexes) {
      const transfer = transfers[index]!;
      mark(transfer.fromAccountId, d - 1);
      mark(transfer.toAccountId, d - 1);
      const to = indexOf.get(transfer.toAccountId);
      if (to !== undefined && accounts[to]!.tax !== undefined) due[to]![d] = 1;
    }
  });
  return due;
}
