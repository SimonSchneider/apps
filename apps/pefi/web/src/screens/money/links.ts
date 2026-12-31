// Where the things of Money are edited, and where what a Salary or a Bill
// makes leads. The pages of Salaries and Bills are another folder's: this is
// the one place here that knows their addresses.
import type { SourceShown } from "../../calc/plans/index.ts";
import { placeOf } from "../accounts/uses.ts";

export const moneyPlace = {
  ...placeOf,
  /** One Bill. A Bill account is at `billAccount`. */
  bill: (id: string): string => `/money/bills/item/${id}`,
};

/** The page of what a Transfer Template is made from: the Salary, the Bill, or for the row of a whole Bill account, that. */
export function sourceHref(source: SourceShown): string | undefined {
  if (source.type === "salary") return source.id === null ? undefined : moneyPlace.salary(source.id);
  if (source.id !== null) return moneyPlace.bill(source.id);
  return source.billAccount === null ? undefined : moneyPlace.billAccount(source.billAccount);
}
