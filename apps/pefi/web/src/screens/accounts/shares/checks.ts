// What pefigo checks before it saves an investment round, a share change or an
// option (internal/model/startup_shares.go). Each gives the reason to show next
// to the field, or nothing when the value can be saved.
import type { Row } from "platform/sync/store.ts";
import { type Day, dayOf } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";

/** pefigo's checkRequired for a date: day 0, 1970-01-01, is how "no date" is stored. */
export function dateError(day: Day | undefined): string | undefined {
  return day === undefined || day === 0 ? "It needs a date." : undefined;
}

/** pefigo's ShareChangeInput.check: what was received for shares sold is a positive amount too. */
export function priceError(price: number | null): string | undefined {
  return price !== null && price < 0 ? "The total price can’t be below zero. For shares sold it is what was received, as a positive amount." : undefined;
}

/**
 * pefigo's checks of a share change's Cash Account: not the account that
 * holds the shares, and no Startup Share account, which holds no money to pay
 * with and would lose what is paid into it.
 */
export function cashError(cashId: string | null, accountId: string | null, accounts: readonly Pick<Row<"account">, "id" | "startup">[]): string | undefined {
  if (cashId === null) return undefined;
  if (cashId === accountId) return "The cash account can’t be the account that holds the shares.";
  return accounts.find((a) => a.id === cashId)?.startup ? "The cash account can’t be a Startup Share account." : undefined;
}

/** pefigo's checkRequired for an option's Source Account. */
export function sourceError(sourceId: string | null): string | undefined {
  return sourceId === null ? "An option needs the account that pays the strike price." : undefined;
}

type Dated = Pick<Row<"shareChange">, "date" | "offset" | "event">;

/** A share change's day as pefigo stores it: in an Event the days after the Event's date, and else the day itself. */
export function storedDay(change: Dated): number | undefined {
  if (change.event !== null) return change.offset ?? 0;
  return /^\d{4}-\d{2}-\d{2}$/.test(change.date) ? dayOf(change.date) : undefined;
}

/**
 * pefigo keeps one share change per account and stored day: its migration
 * 0014, which meant to allow several, never took effect. The stored day of a
 * share change in an Event is its days after the Event's date, so two at +0
 * of different Events collide, and two on one real day don't if one of them
 * is in an Event. Carried over as it is.
 */
export function clashError(book: Pick<Book, "shareChange">, change: Pick<Row<"shareChange">, "id" | "account">, as: Dated): string | undefined {
  const day = storedDay(as);
  if (day === undefined) return undefined;
  const other = book.shareChange.some((c) => c.id !== change.id && c.account === change.account && storedDay(c) === day);
  if (!other) return undefined;
  return as.event !== null ? "This account already has a share change that many days after an Event’s date. pefigo keeps one for each." : "This account already has a share change on that day. pefigo keeps one a day.";
}
