// The numbers that say whether an import brought over what pefigo has.
import type { Book } from "./book.ts";

/**
 * The sum of the latest balance of every account that isn't a Startup Share
 * account, as tools/export-pefigo.py writes it into its file as
 * checks.latest_balances_total. An uncertain balance counts as its mean.
 */
export interface Latest {
  /** In the economy's currency. Missing if it can't be a number. */
  total: number | null;
  /** How many accounts are in it. */
  accounts: number;
  /** How many have no balance at all. */
  withoutBalance: number;
  /** How many have a latest balance that can't be read. */
  unreadable: number;
}

const NUMBER = /^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$/;

function numberOf(text: string): number | undefined {
  const trimmed = text.replace(/^[ \n]+|[ \n]+$/g, "");
  const n = NUMBER.test(trimmed) ? Number(trimmed) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/**
 * The mean of an amount: x of fixed(x), the middle of uniform(a,b), m of
 * normal(m,sd). plain also takes a number alone, which is how pefi stores a
 * fixed amount. Undefined if it is none of them.
 */
export function meanOf(amount: unknown, plain: boolean): number | undefined {
  if (typeof amount !== "string") return undefined;
  const open = amount.indexOf("(");
  if (open < 0) return plain ? numberOf(amount) : undefined;
  const kind = amount.slice(0, open);
  const inside = amount.slice(open + 1);
  if (kind === "fixed") {
    const close = inside.indexOf(")");
    return close < 0 ? undefined : numberOf(inside.slice(0, close));
  }
  if (kind !== "uniform" && kind !== "normal") return undefined;
  const comma = inside.indexOf(",");
  const close = inside.indexOf(")", comma + 1);
  if (comma < 0 || close < 0) return undefined;
  const a = numberOf(inside.slice(0, comma));
  const b = numberOf(inside.slice(comma + 1, close));
  if (a === undefined || b === undefined) return undefined;
  if (kind === "normal") return b > 0 ? a : undefined;
  return a < b && Number.isFinite((a + b) / 2) ? (a + b) / 2 : undefined;
}

/** Adds up without losing the small ones among large ones (Neumaier's sum), as the script's sum is exact. */
function sum(values: number[]): number {
  let total = 0;
  let lost = 0;
  for (const value of values) {
    const next = total + value;
    lost += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  return total + lost;
}

function latestOf<A, B>(accounts: A[], balances: B[], idOf: (a: A) => unknown, accountOf: (b: B) => unknown, later: (b: B, than: B) => boolean, mean: (b: B) => number | undefined): Latest {
  const latest = new Map<unknown, B>();
  for (const b of balances) {
    const known = latest.get(accountOf(b));
    if (!known || later(b, known)) latest.set(accountOf(b), b);
  }
  const means: number[] = [];
  let withoutBalance = 0;
  let unreadable = 0;
  for (const a of accounts) {
    const balance = latest.get(idOf(a));
    const value = balance && mean(balance);
    if (!balance) withoutBalance++;
    else if (value === undefined) unreadable++;
    else means.push(value);
  }
  const total = sum(means);
  return { total: Number.isFinite(total) ? total : null, accounts: means.length, withoutBalance, unreadable };
}

/** From the tables of an export, exactly as the script does it. */
export function latestInFile(tables: Record<string, Record<string, unknown>[]>): Latest {
  const startup = new Set((tables["startup_share_account"] ?? []).map((row) => row["account_id"]));
  return latestOf(
    (tables["account"] ?? []).filter((row) => !startup.has(row["id"])),
    (tables["account_snapshot"] ?? []).filter((row) => Number.isInteger(row["date"])),
    (row) => row["id"],
    (row) => row["account_id"],
    (row, than) => (row["date"] as number) > (than["date"] as number),
    (row) => meanOf(row["balance"], false),
  );
}

/** From what is in an economy. imported leaves out the accounts that were made here. */
export function latestInBook(book: Book, imported = false): Latest {
  return latestOf(
    book.account.filter((a) => !a.startup && (!imported || a.importedAt !== null)),
    book.balance,
    (a) => a.id,
    (b) => b.account,
    (b, than) => b.date > than.date,
    (b) => meanOf(b.amount, true),
  );
}

/** Whether two of them say the same, to a hundredth: the sums are rounded differently. */
export function sameLatest(a: Latest, b: Latest): boolean {
  const totals = a.total === null || b.total === null ? a.total === b.total : Math.abs(a.total - b.total) <= 0.01;
  return totals && a.accounts === b.accounts && a.withoutBalance === b.withoutBalance && a.unreadable === b.unreadable;
}
