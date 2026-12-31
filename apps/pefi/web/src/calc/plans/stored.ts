/**
 * The rows of a Book as pefigo reads them: each list in the order of the
 * query pefigo has for it, and each date as pefigo stores it. An entry in an
 * Event has no dates: its stored days are days after the Event's.
 */
import type { Row } from "platform/sync/store.ts";
import type { Book } from "../../model/book.ts";
import { type Day, dateOf, dayOf } from "../day.ts";
import { parseFloat64 } from "../gonum.ts";
import { type Value, decode, fixed } from "../uncertain.ts";
import { compareNumber, compareText, sorted } from "./text.ts";

/** A number as it is stored where it can't be uncertain, and as pefigo writes it into fixed(…). */
const PLAIN = /^-?[0-9]+(?:\.[0-9]+)?$/;

/**
 * The value of a stored amount: a number, or fixed(x), uniform(min,max) or
 * normal(mean,sd). It throws for any other text, where pefigo fails to decode.
 * No text at all is 0: pefigo always stores one, and here a field can be left out.
 */
export function storedValue(text: string): Value {
  if (text === "") return fixed(0);
  if (PLAIN.test(text)) return fixed(Number(text));
  const number = parseFloat64(text);
  return number === null ? decode(text) : fixed(number);
}

/** A stored day: the days after the Event's date in an Event, and otherwise the days since 1970. No date is day 0. */
export function storedDay(inEvent: boolean, date: string, offset: number | null): number {
  return inEvent ? (offset ?? 0) : date === "" ? 0 : dayOf(date);
}

/** A stored end, which there may be none of. */
export function storedEnd(inEvent: boolean, date: string, offset: number | null): number | null {
  return inEvent ? offset : date === "" ? null : dayOf(date);
}

/** The day of a date that is always a date, such as an Event's. No date is day 0. */
export function dayOrZero(date: string): Day {
  return date === "" ? 0 : dayOf(date);
}

/**
 * The recurrence of a transfer or a salary as pefigo stores it. One date in an
 * Event is the date that many days after 1970-01-01.
 */
export function storedRecurrence(row: { readonly recurrence: string; readonly onceOffset: number | null; readonly event: string | null }): string {
  return row.event !== null && row.onceOffset !== null ? dateOf(row.onceOffset) : row.recurrence;
}

/** The recurrence with the Event at a day: one date in an Event is that many days after it. */
export function placedRecurrence(row: { readonly recurrence: string; readonly onceOffset: number | null; readonly event: string | null }, at: Day): string {
  return row.event !== null && row.onceOffset !== null ? dateOf(at + row.onceOffset) : row.recurrence;
}

export interface StoredBalance {
  readonly accountId: string;
  readonly day: Day;
  /** As stored. Read with storedValue where pefigo decodes it, so that it fails where pefigo does. */
  readonly amount: string;
}

export interface Stored {
  readonly book: Book;
  /** By date, name and ID (ListEvents). */
  readonly events: readonly Row<"event">[];
  /** By name and ID (ListAccounts). */
  readonly accounts: readonly Row<"account">[];
  /** By ID (ListGrowthModels). */
  readonly growths: readonly Row<"growth">[];
  /** By stored recurrence, priority, name, stored start, the time they were made and the order pefigo stored them in (GetTransferTemplates). */
  readonly transfers: readonly Row<"transfer">[];
  /** The parts of something, by what they are a part of and ID. */
  readonly transferEnds: readonly Row<"transferEnd">[];
  /** By name and ID (ListSalaries). */
  readonly salaries: readonly Row<"salary">[];
  readonly salaryAmounts: readonly Row<"salaryAmount">[];
  readonly salaryAdjustments: readonly Row<"salaryAdjustment">[];
  readonly partialLeaves: readonly Row<"partialLeave">[];
  readonly fullLeaves: readonly Row<"fullLeave">[];
  readonly salaryEnds: readonly Row<"salaryEnd">[];
  /** By name and ID (ListBillAccounts). */
  readonly billAccounts: readonly Row<"billAccount">[];
  /** By Bill account, name and ID (ListAllBills). */
  readonly bills: readonly Row<"bill">[];
  readonly billAmounts: readonly Row<"billAmount">[];
  readonly billEnds: readonly Row<"billEnd">[];
  /** The Startup Share accounts, by ID (ListStartupShareAccounts). */
  readonly startups: readonly Row<"account">[];
  readonly rounds: readonly Row<"round">[];
  readonly shareChanges: readonly Row<"shareChange">[];
  /** By account, the day they were granted and ID (ListAllStartupShareOptions). */
  readonly options: readonly Row<"option">[];
  /** By name and ID. */
  readonly accountTypes: readonly Row<"accountType">[];
  readonly categories: readonly Row<"category">[];
  /** By the day they apply from and ID (ListSweYearlyParams). */
  readonly yearlyParams: readonly Row<"yearlyParams">[];
  /** By date, name and ID (GetSpecialDates). */
  readonly specialDates: readonly Row<"specialDate">[];
  /** Of the accounts there are, by account and day (ListSnapshots). */
  readonly balances: readonly StoredBalance[];
}

const byNameAndId = (a: { name: string; id: string }, b: { name: string; id: string }) => compareText(a.name, b.name) || compareText(a.id, b.id);
const part = <T extends { id: string }>(owner: (row: T) => string | null) => (a: T, b: T) => compareText(owner(a) ?? "", owner(b) ?? "") || compareText(a.id, b.id);
type Dated = { date: string; name: string; id: string };

export function storedOf(book: Book): Stored {
  // By account and then day. Each account's are put in order by themselves: comparing the IDs of every pair is most of the work otherwise.
  const byAccount = new Map<string, StoredBalance[]>(book.account.map((a) => [a.id, []]));
  for (const b of book.balance) {
    // A balance of an account that is gone counts for nothing: pefigo deletes an account's Snapshots with it.
    const own = b.account === null ? undefined : byAccount.get(b.account);
    if (own !== undefined) own.push({ accountId: b.account!, day: dayOrZero(b.date), amount: b.amount });
  }
  const balances = [...byAccount.keys()].sort(compareText).flatMap((id) => byAccount.get(id)!.sort((a, b) => compareNumber(a.day, b.day)));
  return {
    book,
    events: sorted(book.event, (a: Dated, b: Dated) => compareNumber(dayOrZero(a.date), dayOrZero(b.date)) || byNameAndId(a, b)),
    accounts: sorted(book.account, byNameAndId),
    growths: book.growth,
    transfers: sorted(
      book.transfer,
      (a, b) =>
        compareText(storedRecurrence(a), storedRecurrence(b)) ||
        compareNumber(a.priority ?? 0, b.priority ?? 0) ||
        compareText(a.name, b.name) ||
        compareNumber(storedDay(a.event !== null, a.start, a.startOffset), storedDay(b.event !== null, b.start, b.startOffset)) ||
        compareNumber(a.createdAt ?? 0, b.createdAt ?? 0) ||
        // pefigo leaves the rest to the order they were stored in, which an imported one's order says. One made here has none, and comes after, as toPefigo writes it.
        compareNumber(a.order ?? Infinity, b.order ?? Infinity) ||
        compareText(a.id, b.id),
    ),
    transferEnds: sorted(book.transferEnd, part((e) => e.transfer)),
    salaries: sorted(book.salary, byNameAndId),
    salaryAmounts: sorted(book.salaryAmount, part((p) => p.salary)),
    salaryAdjustments: sorted(book.salaryAdjustment, part((p) => p.salary)),
    partialLeaves: sorted(book.partialLeave, part((p) => p.salary)),
    fullLeaves: sorted(book.fullLeave, part((p) => p.salary)),
    salaryEnds: sorted(book.salaryEnd, part((p) => p.salary)),
    billAccounts: sorted(book.billAccount, byNameAndId),
    bills: sorted(book.bill, (a, b) => compareText(a.billAccount ?? "", b.billAccount ?? "") || byNameAndId(a, b)),
    billAmounts: sorted(book.billAmount, part((p) => p.bill)),
    billEnds: sorted(book.billEnd, part((p) => p.bill)),
    startups: book.account.filter((a) => a.startup),
    rounds: sorted(book.round, part((p) => p.account)),
    shareChanges: sorted(book.shareChange, part((p) => p.account)),
    options: sorted(book.option, (a, b) => compareText(a.account ?? "", b.account ?? "") || compareNumber(dayOrZero(a.granted), dayOrZero(b.granted)) || compareText(a.id, b.id)),
    accountTypes: sorted(book.accountType, byNameAndId),
    categories: sorted(book.category, byNameAndId),
    yearlyParams: sorted(book.yearlyParams, (a, b) => compareNumber(dayOrZero(a.start), dayOrZero(b.start)) || compareText(a.id, b.id)),
    // pefigo stores a Special Date's date as text, and orders by the text.
    specialDates: sorted(book.specialDate, (a: Dated, b: Dated) => compareText(a.date, b.date) || byNameAndId(a, b)),
    balances,
  };
}
