// What was recorded of every account, in the order of the days, and the
// questions a screen asks of it: what an account held last, on a day, and
// before it.
import type { Row } from "platform/sync/store.ts";
import { parseValue } from "../../calc/amount.ts";
import { type Day, parseDate } from "../../calc/day.ts";
import { type Value, fixed, mean } from "../../calc/uncertain.ts";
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
