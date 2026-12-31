/**
 * What was recorded of every account, in the order of the days, and what the
 * Balances screens ask of it: what an account held last, on a day and before
 * it, what a new balance changes, what a day's balances add up to, and how
 * one account went. Unlike the rest of the plans these read a Book alone, and
 * never throw: a balance that can't be read counts as nothing, and says so.
 */
import type { Row } from "platform/sync/store.ts";
import { parseValue } from "../amount.ts";
import { type Day, parseDate } from "../day.ts";
import { type Value, fixed, mean } from "../uncertain.ts";
import type { Book } from "../../model/book.ts";

/** A balance as the screens read it. */
export interface Recorded {
  balance: Row<"balance">;
  /** The account, which a balance on screen always has. */
  account: string;
  date: string;
  day: Day;
  /** What it says. Missing if the stored text can't be read, which pefigo wouldn't have saved. */
  value: Value | undefined;
  /** What it counts as: the number itself, or the mean of an uncertain value. Not a number if it can't be read. */
  mean: number;
  /** Whether it is a range and not one number. */
  uncertain: boolean;
}

/** The value of a stored amount: nothing is 0, as in pefigo, and what can't be read is undefined. */
export function valueOf(stored: string): Value | undefined {
  if (stored === "") return fixed(0);
  try {
    return parseValue(stored);
  } catch {
    return undefined;
  }
}

function recordedOf(balance: Row<"balance">): Recorded | undefined {
  if (balance.account === null) return undefined;
  let day: Day;
  try {
    day = parseDate(balance.date);
  } catch {
    return undefined;
  }
  const value = valueOf(balance.amount);
  return { balance, account: balance.account, date: balance.date, day, value, mean: value ? mean(value) : NaN, uncertain: value !== undefined && value.kind !== "fixed" };
}

const built = new WeakMap<Book, Map<string, Recorded[]>>();

/** Every account's balances, oldest first. A Book never changes, so this is worked out once for each. */
export function recordedBy(book: Book): Map<string, Recorded[]> {
  let by = built.get(book);
  if (by) return by;
  by = new Map();
  for (const balance of book.balance) {
    const recorded = recordedOf(balance);
    if (!recorded) continue;
    const list = by.get(recorded.account);
    if (list) list.push(recorded);
    else by.set(recorded.account, [recorded]);
  }
  for (const list of by.values()) list.sort((a, b) => a.day - b.day);
  built.set(book, by);
  return by;
}

const NONE: readonly Recorded[] = [];

/** One account's balances, oldest first. */
export function recordedOn(book: Book, accountId: string): readonly Recorded[] {
  return recordedBy(book).get(accountId) ?? NONE;
}

/** The place of the last balance on or before a day, or -1. */
function placeAt(list: readonly Recorded[], day: Day): number {
  let [lo, hi] = [0, list.length - 1];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.day <= day) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi;
}

/**
 * An account's latest balance. As in pefigo it is the one with the last date,
 * also when that is after today: its Net Worth and its list of accounts take
 * it so (ListLatestSnapshotPerAccount has no day).
 */
export function latest(list: readonly Recorded[]): Recorded | undefined {
  return list.at(-1);
}

/** The balance of exactly this day. */
export function onDay(list: readonly Recorded[], day: Day): Recorded | undefined {
  const found = list[placeAt(list, day)];
  return found?.day === day ? found : undefined;
}

/** The latest balance on or before a day: what the account held then, as pefigo's Balance History and forecast carry it forward. */
export function asOf(list: readonly Recorded[], day: Day): Recorded | undefined {
  return list[placeAt(list, day)];
}

/** The latest balance before a day: what a new balance of that day is held against. */
export function before(list: readonly Recorded[], day: Day): Recorded | undefined {
  return list[placeAt(list, day - 1)];
}

/** What a balance counts as. */
export interface Counted {
  mean: number;
  uncertain: boolean;
}

/** What a stored amount counts as, or nothing for "" and for what can't be read. */
export function counted(stored: string): Counted | undefined {
  const value = stored === "" ? undefined : valueOf(stored);
  return value && { mean: mean(value), uncertain: value.kind !== "fixed" };
}

const known = (counted: Counted | undefined): number => (counted && !Number.isNaN(counted.mean) ? counted.mean : 0);

/** The change that a balance makes after another one, or after none. Nothing for a balance that can't be read. */
export function changeOf(now: Counted | undefined, last: Counted | undefined): number | undefined {
  if (!now || Number.isNaN(now.mean)) return undefined;
  return now.mean - known(last);
}

/** What accounts hold together, each by what it counts as. One that can't be read counts as nothing. */
export function heldTogether(balances: readonly (Counted | undefined)[]): number {
  return balances.reduce((sum: number, balance) => sum + known(balance), 0);
}

/** What the accounts of these lists held together on a day, each at its latest balance on or before it. */
export function heldOn(lists: readonly (readonly Recorded[])[], day: Day): number {
  return heldTogether(lists.map((list) => asOf(list, day)));
}

/** What a day's balances add up to. Balances that can't be read are left out. */
export interface DayTotal {
  /** How many of the accounts in sight have a balance of the day, and how many there are. */
  count: number;
  of: number;
  /** The sum of what was recorded that day, on every account. */
  recorded: number;
  /** What the day's balances changed in Net Worth: the sum of every account's change. */
  change: number;
}

/** The total of a day's accounts: each with what counts as its balance of the day, what that changed, and whether it is out of sight. */
export function dayTotal(accounts: Iterable<{ now: Counted | undefined; change: number | undefined; quiet: unknown }>): DayTotal {
  const total: DayTotal = { count: 0, of: 0, recorded: 0, change: 0 };
  for (const account of accounts) {
    if (!account.quiet) total.of++;
    if (account.change === undefined) continue;
    if (!account.quiet) total.count++;
    total.recorded += account.now!.mean;
    total.change += account.change;
  }
  return total;
}

/** How a balance compares with the one in the table's row beneath it. */
export type Mark = "up" | "down" | "same";

/** As in pefigo, a cell is held against the row beneath, where no balance counts as 0, and not against the account's last balance. */
export function markAgainst(cell: Recorded | undefined, beneath: Recorded | undefined): Mark {
  if (!cell) return "same";
  const was = beneath?.mean ?? 0;
  return cell.mean > was ? "up" : cell.mean < was ? "down" : "same";
}

/** A balance on a day, as a chart draws it. */
export interface DayValue {
  day: Day;
  value: number;
}

/** How an account went: every readable balance up to today, oldest first. Later ones are plans, not history, as in pefigo's Balance History. */
export function accountHistory(list: readonly Recorded[], today: Day): DayValue[] {
  return list.filter((r) => r.day <= today && !Number.isNaN(r.mean)).map((r) => ({ day: r.day, value: r.mean }));
}

/**
 * An account's last year for a spark line: what it held when the year began,
 * each balance since, and today, where it still holds its last one. Empty
 * without a balance up to today.
 */
export function accountSpark(list: readonly Recorded[], today: Day, days = 365): DayValue[] {
  const history = accountHistory(list, today);
  const last = history.at(-1);
  if (!last) return [];
  const from = today - days;
  const points = history.filter((p) => p.day > from);
  const start = asOf(list, from);
  if (start && !Number.isNaN(start.mean)) points.unshift({ day: from, value: start.mean });
  if (last.day < today) points.push({ day: today, value: last.value });
  return points;
}
