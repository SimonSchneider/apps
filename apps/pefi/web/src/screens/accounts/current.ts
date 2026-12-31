// What every account holds now, its growth model of today and the Net Worth,
// from the shared calculations (calc/README.md), by the Book's own rows.
import type { Row } from "platform/sync/store.ts";
import { type Household, type NetWorth, type StartupShown, accounts, netWorth, rateOf, startupShares } from "../../calc/plans/index.ts";
import { answer } from "../../model/households.ts";
import { byName } from "../balances/order.ts";

export type { NetWorth };

export interface Current {
  account: Row<"account">;
  /** The mean of its latest balance, whatever its date, or what a Startup Share account without balances is worth today. */
  balance: number | undefined;
  /** The date of that balance, or of the round that values the shares. */
  date: string | undefined;
  /** Whether the number is what the rounds value the shares at, and not a recorded balance. */
  byRound: boolean;
  /** The growth model the Baseline applies today, with its mean rate a year. */
  growth: { id: string; rate: number; uncertain: boolean } | undefined;
}

export interface Now {
  /** By name and id, as pefigo lists them. */
  accounts: Current[];
  worth: NetWorth;
  /** What each Startup Share account holds today, by account. */
  shares: Map<string, StartupShown>;
  /** Why the numbers couldn't be worked out, such as a balance that can't be read. The accounts are then listed without them. */
  error: string | undefined;
}

function work(h: Household): Now {
  const { book } = h;
  const rows = new Map(book.account.map((account) => [account.id, account]));
  const growths = new Map(book.growth.map((growth) => [growth.id, growth]));
  const worked = answer(() => {
    const listed = accounts(h).flatMap((shown): Current[] => {
      const account = rows.get(shown.id);
      if (!account) return [];
      const model = shown.growthId === null ? undefined : growths.get(shown.growthId);
      const growth = model && shown.annualRate !== null ? { id: model.id, rate: shown.annualRate, uncertain: rateOf(model.rate).uncertain } : undefined;
      return [{ account, balance: shown.balance ?? undefined, date: shown.balanceDate ?? undefined, byRound: shown.byRound, growth }];
    });
    return { accounts: listed, worth: netWorth(h), shares: new Map(startupShares(h).map((shown) => [shown.accountId, shown])) };
  });
  if (worked.error === undefined) return { ...worked.value, error: undefined };
  const listed = [...book.account].sort(byName).map((account): Current => ({ account, balance: undefined, date: undefined, byRound: false, growth: undefined }));
  return { accounts: listed, worth: { total: 0, assets: 0, liabilities: 0 }, shares: new Map(), error: worked.error };
}

const worked = new WeakMap<Household, Now>();

/** Worked out once for a Household. */
export function currentOf(h: Household): Now {
  let now = worked.get(h);
  if (!now) worked.set(h, (now = work(h)));
  return now;
}
