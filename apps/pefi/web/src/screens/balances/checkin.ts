// The check-in of one day: every account that takes balances with what it held
// last and what was recorded that day, the change of each, and the day's total.
// The numbers are those of calc/plans/recorded.ts. Here they are arranged.
import type { Row } from "platform/sync/store.ts";
import type { Day } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";
import { type Counted, type DayTotal, type Recorded, before, changeOf, counted, dayTotal, heldTogether, onDay, recordedOn } from "../../calc/plans/index.ts";
import { type Group, groupsOf, unplannedEvents, withBalances } from "./order.ts";

export type { Counted, DayTotal };

export interface CheckInRow {
  account: Row<"account">;
  /** The balance of the day, if one was recorded. */
  entered: Recorded | undefined;
  /** The latest balance before the day: what the account is taken to hold until a new one is recorded. */
  last: Recorded | undefined;
  /** What counts as the day's balance: what is being typed, or else what was recorded. */
  now: Counted | undefined;
  /** What the day's balance changed: it less the last one, or less nothing for a first balance. Missing without a balance of the day. */
  change: number | undefined;
  /** Why it is kept out of the way: its Event isn't planned, or it was hidden on this device. */
  quiet: "event" | "hidden" | undefined;
}

export interface CheckInGroup extends Group {
  rows: CheckInRow[];
  /** What the group's accounts held together on the day, each at the day's balance or its last one. */
  held: number;
}

export interface CheckIn {
  groups: CheckInGroup[];
  /** The accounts that are out of the way, by name. */
  quiet: CheckInRow[];
  total: DayTotal;
}

/**
 * The check-in of a day. hidden has the ids of the accounts that this device
 * keeps out of the way. typed has what is in a field and not saved yet, as it
 * would be stored, by account: it counts as if it were, so that the change and
 * the total follow the typing. "" there is a field that was emptied.
 */
export function checkIn(book: Book, day: Day, hidden: ReadonlySet<string> = new Set(), typed: ReadonlyMap<string, string> = new Map()): CheckIn {
  const unplanned = unplannedEvents(book);
  const rows = new Map<string, CheckInRow>();
  for (const account of withBalances(book)) {
    const list = recordedOn(book, account.id);
    const [entered, last] = [onDay(list, day), before(list, day)];
    const now = typed.has(account.id) ? counted(typed.get(account.id)!) : entered;
    const quiet = account.event !== null && unplanned.has(account.event) ? "event" : hidden.has(account.id) ? "hidden" : undefined;
    rows.set(account.id, { account, entered, last, now, change: changeOf(now, last), quiet });
  }
  const shown = (quiet: boolean) => groupsOf(book, [...rows.values()].filter((row) => (row.quiet !== undefined) === quiet).map((row) => row.account));
  const groups = shown(false).map((group) => {
    const own = group.accounts.map((account) => rows.get(account.id)!);
    return { ...group, rows: own, held: heldTogether(own.map((row) => row.now ?? row.last)) };
  });
  const quiet = shown(true).flatMap((group) => group.accounts.map((account) => rows.get(account.id)!));
  return { groups, quiet, total: dayTotal(rows.values()) };
}

/** What accounts should hold on the day, by account. Payday has some. */
export type Suggested = ReadonlyMap<string, number>;

export const NONE: Suggested = new Map();

/** What is recorded for every account in sight that has a suggested balance, and none of the day or typed. */
export function asSuggested(checkIn: CheckIn, suggested: Suggested): { account: string; amount: string }[] {
  return checkIn.groups.flatMap((group) => group.rows.filter((row) => !row.now && !row.entered && suggested.has(row.account.id)).map((row) => ({ account: row.account.id, amount: String(suggested.get(row.account.id)) })));
}

/**
 * What "same as last time" writes: for every account in sight without a
 * balance of the day, its last one again. It changes no number, as an account
 * keeps its last balance anyway: it only says that the account was looked at.
 * One that has a suggested balance isn't the same as last time.
 */
export function sameAsLast(checkIn: CheckIn, suggested: Suggested = NONE): { account: string; amount: string }[] {
  return checkIn.groups.flatMap((group) => group.rows.filter((row) => !row.now && !row.entered && row.last && !suggested.has(row.account.id)).map((row) => ({ account: row.account.id, amount: row.last!.balance.amount })));
}
