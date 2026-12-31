// How a list says a stored value that may be uncertain or a recurrence, where
// there is no room for the field's own words, and what it calls having no
// Account Type.
import { LAST_DAY, validPattern } from "../../calc/pattern.ts";
import { mean } from "../../calc/uncertain.ts";
import { amount, amountRange, monthName, nth, num, percent, shortDate } from "../format.ts";
import { type MonthDay, daySaid, onceDate, readPattern } from "./pattern.ts";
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

/** A date of every year: "1 January", "the last day of February". */
const dateSaid = (day: MonthDay, month: number): string => (day === LAST_DAY ? `the last day of ${monthName(month)}` : `${day} ${monthName(month)}`);

/**
 * When something comes again, in the words of the picker: "Every month on the
 * 25th", "Every month on the last day", "Every 3rd month on the 15th", "Every
 * year on 1 January", "Every day", "Once, on 1 Mar 2028", and "Never" for none. A pattern that fits no
 * such words is said as it is written. In an Event, once is days after the
 * Event's date instead of a pattern, so give those where the row has them.
 * Every list says a recurrence with this.
 */
export function recurrenceSaid(recurrence: string, onceOffset: number | null = null, event?: { date: string }): string {
  const once = onceDate(recurrence, onceOffset, event);
  if (once !== undefined) return `Once, on ${shortDate(once)}`;
  if (recurrence === "") return event && onceOffset !== null ? "Once" : "Never";
  const choice = readPattern(recurrence);
  switch (choice.kind) {
    case "daily":
      return "Every day";
    case "monthly":
      return `Every month on ${daySaid(choice.day)}`;
    case "everyN":
      // Every 12th month is December alone.
      return choice.n === 12 ? `Every year on ${dateSaid(choice.day, 12)}` : `Every ${nth(choice.n)} month on ${daySaid(choice.day)}`;
    case "yearly":
      return `Every year on ${dateSaid(choice.day, choice.month)}`;
    default:
      return validPattern(recurrence) ? `On the days of ${recurrence}` : `${recurrence}, which isn’t a date pattern`;
  }
}

/** Words that start a line, for the middle of a sentence: "every month on the 25th". */
export const inSentence = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);
