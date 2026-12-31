// The check-in of one day: every account that takes balances with what it held
// last and what was recorded that day, the change of each, and the day's total.
import type { Row } from "platform/sync/store.ts";
import type { Day } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";
import { type Group, groupsOf, unplannedEvents, withBalances } from "./order.ts";
import { type Recorded, before, onDay, recordedOn, valueOf } from "./recorded.ts";
import { mean } from "../../calc/uncertain.ts";

/** What a balance counts as. */
export interface Counted {
  mean: number;
  uncertain: boolean;
}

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

/** What the day's balances add up to. Balances that can't be read are left out. */
export interface DayTotal {
  /** How many of the accounts in sight have a balance of the day, and how many there are. */
  count: number;
  of: number;
  /** The sum of what was recorded that day, on every account. */
  recorded: number;
  /** What the day's balances changed in Net Worth: the sum of every account's change. */
  change: number;
}

export interface CheckIn {
  groups: CheckInGroup[];
  /** The accounts that are out of the way, by name. */
  quiet: CheckInRow[];
  total: DayTotal;
}

const known = (counted: Counted | undefined): number => (counted && !Number.isNaN(counted.mean) ? counted.mean : 0);

/** The change that a balance makes after another one, or after none. */
export function changeOf(now: Counted | undefined, last: Counted | undefined): number | undefined {
  if (!now || Number.isNaN(now.mean)) return undefined;
  return now.mean - known(last);
}

/** What a stored amount counts as, or nothing for "" and for what can't be read. */
function counted(stored: string): Counted | undefined {
  const value = stored === "" ? undefined : valueOf(stored);
  return value && { mean: mean(value), uncertain: value.kind !== "fixed" };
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
    return { ...group, rows: own, held: own.reduce((sum, row) => sum + known(row.now ?? row.last), 0) };
  });
  const quiet = shown(true).flatMap((group) => group.accounts.map((account) => rows.get(account.id)!));
  const total: DayTotal = { count: 0, of: 0, recorded: 0, change: 0 };
  for (const row of rows.values()) {
    if (!row.quiet) total.of++;
    if (row.change === undefined) continue;
    if (!row.quiet) total.count++;
    total.recorded += row.now!.mean;
    total.change += row.change;
  }
  return { groups, quiet, total };
}

/**
 * What "same as last time" writes: for every account in sight without a
 * balance of the day, its last one again. It changes no number, as an account
 * keeps its last balance anyway: it only says that the account was looked at.
 */
export function sameAsLast(checkIn: CheckIn): { account: string; amount: string }[] {
  return checkIn.groups.flatMap((group) => group.rows.filter((row) => !row.now && !row.entered && row.last).map((row) => ({ account: row.account.id, amount: row.last!.balance.amount })));
}
