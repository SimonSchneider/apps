import { useChanges } from "platform/ui/hooks.ts";
import type { Household } from "../calc/plans/index.ts";
import type { TaxQuestion } from "../tax/answers.ts";
import { taxTables } from "../tax/device.ts";
import { Households } from "./households.ts";
import { useBook } from "./useBook.ts";

export { type Answer, answer, plainOf } from "./households.ts";

/** This device's: its clock, and the tax answers it has. */
const households = new Households(taxTables);

/**
 * The Household of the economy that is open: its Book, today, the tax answers
 * on this device and the Book's exchange rates. Every screen that asks gets
 * the same one, and so shares what it has worked out. It is another one, and
 * the screen renders again, when the Book changes, at midnight, and when tax
 * answers have come that a calculation missed. undefined without an economy.
 *
 * Several of the plans throw while the forecast can't be loaded: work those
 * out with `answer`. A forecast in the Web Worker takes `plainOf(h)`.
 */
export function useHousehold(): Household | undefined {
  const book = useBook();
  useChanges(households);
  return book && households.of(book);
}

/** Fetches the tax answers that a forecast in the Web Worker missed (`missing`). The Household is another one when they have come. */
export function wantTax(questions: readonly TaxQuestion[]): void {
  households.want(questions);
}
