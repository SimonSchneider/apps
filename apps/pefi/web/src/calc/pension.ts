/**
 * The ITP1 pension an employer pays on top of a salary.
 */
import { max, min } from "./gonum.ts";

/** A month's ITP1 contribution: 4.5 % of the salary up to 7.5 inkomstbasbelopp a year, and 30 % of what is above. */
export function itp1Pension(monthlyGross: number, inkomstbasbelopp: number): number {
  const cutoff = (inkomstbasbelopp * 7.5) / 12;
  const below = min(monthlyGross, cutoff);
  const above = max(0, monthlyGross - cutoff);
  return below * 0.045 + above * 0.3;
}
