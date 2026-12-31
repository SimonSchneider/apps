// The table of Balances: a row for every day that has a balance, newest first,
// and a column for every account.
import type { Row } from "platform/sync/store.ts";
import { type Day, parseDate } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";
import { groupsOf, type Group } from "./order.ts";
import { type Recorded, asOf, onDay, recordedOn } from "./recorded.ts";

/** How a cell compares with the row beneath it. */
export type Mark = "up" | "down" | "same";

export interface TableRow {
  date: string;
  day: Day;
  /** One for each column: the balance of the day, if there is one. */
  cells: (Recorded | undefined)[];
  marks: Mark[];
  /** What the columns' accounts held together that day, each at its latest balance on or before it. */
  held: number;
}

export interface Table {
  /** The columns, by Account Type as everywhere. */
  groups: Group[];
  accounts: Row<"account">[];
  rows: TableRow[];
}

/**
 * The accounts that have a column: those that take balances, and a Startup
 * Share account only if balances were recorded on it, which pefigo allowed and
 * then ignored, so that they can be seen and removed.
 */
export function columnsOf(book: Book): Row<"account">[] {
  return book.account.filter((account) => !account.startup || recordedOn(book, account.id).length > 0);
}

export function tableOf(book: Book, accounts: readonly Row<"account">[] = columnsOf(book)): Table {
  const groups = groupsOf(book, accounts);
  const columns = groups.flatMap((group) => group.accounts);
  const lists = columns.map((account) => recordedOn(book, account.id));
  const days = [...new Set(lists.flatMap((list) => list.map((r) => r.day)))].sort((a, b) => b - a);
  const dates = new Map(lists.flatMap((list) => list.map((r) => [r.day, r.date] as const)));
  const cells = days.map((day) => lists.map((list) => onDay(list, day)));
  const rows = days.map((day, at): TableRow => {
    const beneath = cells[at + 1];
    const marks = cells[at]!.map((cell, column): Mark => {
      if (!cell) return "same";
      // As in pefigo, a cell is held against the row beneath, where no balance counts as 0, and not against the account's last balance.
      const was = beneath?.[column]?.mean ?? 0;
      return cell.mean > was ? "up" : cell.mean < was ? "down" : "same";
    });
    let held = 0;
    for (const list of lists) {
      const mean = asOf(list, day)?.mean ?? 0;
      if (!Number.isNaN(mean)) held += mean;
    }
    return { date: dates.get(day)!, day, cells: cells[at]!, marks, held };
  });
  return { groups, accounts: columns, rows };
}

/** Every balance of a date, on any account: what deleting the date's row removes, and what changing its date moves. */
export function balancesOf(book: Book, date: string): Row<"balance">[] {
  return book.balance.filter((balance) => balance.date === date && balance.account !== null);
}

/**
 * What moving every balance of one date to another does, as changing a row's
 * date does in pefigo, or why it can't be done. pefigo fails with an error
 * page when an account has a balance on both dates. Here that is said.
 */
export function moveDate(book: Book, from: string, to: string): { moved: Row<"balance">[] } | { error: string } {
  try {
    parseDate(to);
  } catch {
    return { error: "Not a date. Write it as 2026-03-25." };
  }
  const moved = balancesOf(book, from);
  const taken = new Set(balancesOf(book, to).map((balance) => balance.account));
  const both = moved.filter((balance) => taken.has(balance.account));
  if (from !== to && both.length > 0) {
    const names = both.map((balance) => book.account.find((account) => account.id === balance.account)?.name ?? "An account");
    return { error: `${names[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ""} already ${names.length > 1 ? "have" : "has"} a balance on ${to}. Remove one of the two first.` };
  }
  return { moved };
}
