// What pefigo checks before it saves a Bill account, a Bill or one of a
// Bill's parts (internal/model/bill.go, end_date.go, invalid_input.go). Each
// gives the reason to show next to the field, or nothing when the value can
// be saved.
import { currency } from "../../../calc/currency.ts";
import { endError, startError } from "../salaries/checks.ts";
import type { Days } from "../salaries/days.ts";

export { eventError, nameError, recurrenceError } from "../salaries/checks.ts";

/** pefigo's DefaultBillRecurrence: the 1st of every month. */
export const DEFAULT_BILL_RECURRENCE = "*-*-01";

/** How often a Bill Amount is charged. Without one it is monthly, as in pefigo. */
export const PERIODS = ["monthly", "yearly"] as const;

/** pefigo's check of a Bill: it belongs to a Bill account, which has to be there. */
export function billAccountError(id: string | null, known: (id: string) => boolean): string | undefined {
  if (id === null || id === "") return "A bill needs a bill account.";
  return known(id) ? undefined : "That bill account no longer exists.";
}

/** pefigo's checkOneOf for a Bill Amount's period. */
export function periodError(period: string): string | undefined {
  return period === "" || (PERIODS as readonly string[]).includes(period) ? undefined : `Period "${period}" is not monthly or yearly.`;
}

/** pefigo's check of a Bill Amount's currency: none, which is the Default Currency, or one it has. */
export function currencyError(code: string): string | undefined {
  return code === "" || currency(code) ? undefined : `Currency "${code}" is not one of EUR, SEK, USD and GBP.`;
}

/** pefigo's checks of a Bill Amount's days: it needs a start, and an end, which it may be without, has to be after it. */
export function amountDaysError(days: Days): { start?: string; end?: string } {
  const start = startError(days.start);
  if (start !== undefined) return { start };
  const end = endError(days);
  return end === undefined ? {} : { end };
}

/** pefigo's check of a Bill's End: it needs its date. */
export function endDateError(days: Days): { start?: string } {
  const start = startError(days.start, "an End Date");
  return start === undefined ? {} : { start };
}
