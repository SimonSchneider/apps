// What else names an account: the transfers, salaries and bills that move
// money from or to it, and the accounts that pay out to it. They are deleted or
// changed with it, so its page lists them.
import type { Book } from "../../model/book.ts";
import { byName } from "../balances/order.ts";

export interface Use {
  /** What kind of thing it is, in words: "Transfer". */
  what: string;
  id: string;
  name: string;
  /** What it does with the account: "from here". */
  how: string;
  /** Where it is edited. */
  href: string;
}

/**
 * Where each kind of thing is edited. The screens of Money come later: this
 * is the one place that knows their addresses.
 */
export const placeOf = {
  transfer: (id: string): string => `/money/transfers/${id}`,
  salary: (id: string): string => `/money/salaries/${id}`,
  billAccount: (id: string): string => `/money/bills/${id}`,
  account: (id: string): string => `/balances/accounts/${id}`,
};

const named = (name: string): string => name || "No name";

/** Everything that names the account, by kind and then by name. */
export function usesOf(book: Book, accountId: string): Use[] {
  const uses: Use[] = [];
  for (const t of [...book.transfer].sort(byName)) {
    if (t.from !== accountId && t.to !== accountId) continue;
    const how = t.from === accountId && t.to === accountId ? "from here to here" : t.from === accountId ? "from here" : "to here";
    uses.push({ what: "Transfer", id: t.id, name: named(t.name), how, href: placeOf.transfer(t.id) });
  }
  for (const s of [...book.salary].sort(byName)) {
    if (s.to !== accountId && s.pension !== accountId) continue;
    const how = s.to === accountId && s.pension === accountId ? "paid here, and its pension" : s.to === accountId ? "paid here" : "its pension is paid here";
    uses.push({ what: "Salary", id: s.id, name: named(s.name), how, href: placeOf.salary(s.id) });
  }
  for (const b of [...book.billAccount].sort(byName)) {
    if (b.from === accountId) uses.push({ what: "Bills", id: b.id, name: named(b.name), how: "paid from here", href: placeOf.billAccount(b.id) });
  }
  for (const a of [...book.account].sort(byName)) {
    if (a.payoutTo === accountId && a.id !== accountId) uses.push({ what: "Account", id: a.id, name: named(a.name), how: "pays its growth out to here", href: placeOf.account(a.id) });
  }
  const startups = new Map(book.account.map((a) => [a.id, a]));
  const shares = new Map<string, string[]>();
  const add = (startupId: string | null, how: string) => {
    if (startupId === null || !startups.has(startupId)) return;
    const hows = shares.get(startupId) ?? [];
    if (!hows.includes(how)) hows.push(how);
    shares.set(startupId, hows);
  };
  for (const c of book.shareChange) if (c.cash === accountId) add(c.account, "buys or sells shares with money from here");
  for (const o of book.option) if (o.source === accountId) add(o.account, "has options that are paid from here");
  for (const a of [...startups.values()].sort(byName)) {
    for (const how of shares.get(a.id) ?? []) uses.push({ what: "Startup shares", id: a.id, name: named(a.name), how, href: placeOf.account(a.id) });
  }
  return uses;
}
