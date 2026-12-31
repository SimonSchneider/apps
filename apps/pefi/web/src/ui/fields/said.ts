// How a list says a stored value that may be uncertain, where there is no room
// for the field's own words, and what it calls having no Account Type.
import { mean } from "../../calc/uncertain.ts";
import { amount, amountRange, num, percent } from "../format.ts";
import { showAmount, storedValue } from "./stored.ts";

/** What an account without an Account Type is under, as in pefigo. */
export const UNCATEGORIZED = "Uncategorized";

/**
 * A stored amount as a compact field or a cell of a table shows it while
 * nobody types: the number without its currency, with a real minus sign, and
 * an uncertain one as its mean, `≈ 150 000`. Nothing for "", and a text that
 * isn't a value stays as it is.
 */
export function restingAmount(stored: string): string {
  const value = storedValue(stored);
  return value && value.kind !== "fixed" ? `≈ ${num(mean(value))}` : showAmount(stored).replace(/^-/, "\u2212");
}

/** A stored amount: `45 000 kr`, `about 45 000 kr` for normal(m,sd), `10 000–20 000 kr` for uniform(a,b). A text that isn't a value stays as it is. */
export function amountSaid(stored: string, currency?: string): string {
  const value = storedValue(stored);
  if (value?.kind === "fixed") return amount(value.value, currency);
  if (value?.kind === "normal") return `about ${amount(value.mean, currency)}`;
  if (value?.kind === "uniform") return amountRange(value.min, value.max, currency);
  return stored;
}

/** A stored fraction as percent, in the same way: `7 %`, `about 7 %`, `5 % to 9 %`. */
export function percentSaid(stored: string): string {
  const value = storedValue(stored);
  if (value?.kind === "fixed") return percent(value.value, 2);
  if (value?.kind === "normal") return `about ${percent(value.mean, 2)}`;
  if (value?.kind === "uniform") return `${percent(value.min, 2)} to ${percent(value.max, 2)}`;
  return stored;
}
