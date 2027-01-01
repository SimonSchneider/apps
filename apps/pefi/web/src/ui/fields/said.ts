// How a list says a stored value that may be uncertain or a recurrence, where
// there is no room for the field's own words, and what it calls having no
// Account Type.
import { LAST_DAY, validPattern } from "../../calc/pattern.ts";
import { mean } from "../../calc/uncertain.ts";
import { amount, amountRange, monthName, nth, num, percent, shortDate } from "../format.ts";
import { type MonthDay, daySaid, listed, monthsOf, onceDate, readPattern } from "./pattern.ts";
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

/** A part of a pattern: every one, every one that n divides, or one number. */
type Part = { every: true } | { nth: number } | { one: number };

/** A part as it is written, where its numbers are within what it counts. Nothing for what matches nothing, or isn't written plainly. */
function partOf(text: string, min: number, max: number, digits: RegExp): Part | undefined {
  if (text === "*") return { every: true };
  if (/^\*\/[0-9]{1,4}$/.test(text)) {
    const n = Number(text.slice(2));
    if (n === 1) return { every: true };
    if (n < 1 || n > max) return undefined;
    // Only one is left from half the way on: every 7th month is July.
    return n * 2 > max ? { one: n } : { nth: n };
  }
  if (!digits.test(text)) return undefined;
  const one = Number(text);
  return one >= min && one <= max ? { one } : undefined;
}

/** The days of a month that every nth comes to: "the 7th, 14th, 21st and 28th", and for more than five "every 2nd day (the 2nd, 4th, 6th and so on)". */
function daysSaid(n: number): string {
  const days: string[] = [];
  for (let day = n; day <= 31; day += n) days.push(nth(day));
  return days.length <= 5 ? `the ${listed(days)}` : `every ${nth(n)} day (the ${days.slice(0, 3).join(", ")} and so on)`;
}

/**
 * A pattern that the picker has no choice for, in the same words: "Every
 * month on the 7th, 14th, 21st and 28th" for the days that 7 divides, "Every
 * day in June", "Every month of 2027 on the 25th". Nothing for one that these words don't
 * fit, which is then shown as it is written.
 */
function patternSaid(pattern: string): string | undefined {
  const split = pattern.split("-");
  if (split.length !== 3) return undefined;
  const year = partOf(split[0]!, 1, 9999, /^[0-9]{4}$/);
  const month = partOf(split[1]!, 1, 12, /^[0-9]{1,2}$/);
  const day = split[2] === LAST_DAY ? { last: true as const } : partOf(split[2]!, 1, 31, /^[0-9]{1,2}$/);
  if (!year || !month || !day) return undefined;
  const inYear = "one" in year ? ` ${year.one}` : "";
  const ofYear = "one" in year ? ` of ${year.one}` : "";
  // Every nth year is the years that n divides, as every nth month is.
  const years = "nth" in year ? `, in every ${nth(year.nth)} year` : "";
  if ("every" in day) {
    if ("every" in month) return "every" in year ? "Every day" : `Every day${ofYear}${years}`;
    const months = "one" in month ? monthName(month.one) : month.nth > 2 ? listed(monthsOf(month.nth)) : undefined;
    return (months ? `Every day in ${months}${inYear}` : `Every day of every 2nd month${ofYear}`) + years;
  }
  const days = "last" in day ? "the last day" : "one" in day ? `the ${nth(day.one)}` : daysSaid(day.nth);
  if ("every" in month) return `Every month${ofYear} on ${days}${years}`;
  if ("nth" in month) return `Every ${nth(month.nth)} month${ofYear} on ${days}${years}`;
  const date = "one" in day ? `${day.one} ${monthName(month.one)}` : `${days} of ${monthName(month.one)}`;
  // One date of one year is once, which the picker has, unless there is no such day.
  if ("one" in year) return "one" in day ? undefined : `On ${date} ${year.one}`;
  return "nth" in year ? `Every ${nth(year.nth)} year on ${date}` : `Every year on ${date}`;
}

/**
 * When something comes again, in the words of the picker: "Every month on the
 * 25th", "Every month on the last day", "Every 3rd month on the 15th", "Every
 * year on 1 January", "Every day", "Once, on 1 Mar 2028", and "Never" for none. A pattern that the picker has no choice for is said in
 * the same words where they fit, "Every month on the 7th, 14th, 21st and
 * 28th", and else as it is written. In an Event, once is days after the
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
      if (!validPattern(recurrence)) return `${recurrence}, which isn’t a date pattern`;
      return patternSaid(recurrence) ?? `On the days of ${recurrence}`;
  }
}

/** Words that start a line, for the middle of a sentence: "every month on the 25th". */
export const inSentence = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);
