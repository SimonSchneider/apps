// A Transfer Template in words: when it recurs, where its money goes, and
// what it moves.
import { inSentence, readPattern, recurrenceSaid } from "../../../ui/fields/plain.ts";
import { longDate } from "../../../ui/format.ts";

/** Whether a recurrence repeats, as pefigo's Recurring: it has a * somewhere. One without is charged on one day. */
export const recurring = (recurrence: string): boolean => recurrence.includes("*");

/** A recurrence in the sentence at the top of a transfer's own page, where there is room for the whole date. */
export function recurrenceLong(recurrence: string): string {
  const choice = readPattern(recurrence);
  return choice.kind === "once" ? `once, on ${longDate(choice.date)}` : inSentence(recurrenceSaid(recurrence));
}

/** What a transfer is, by its accounts: without a from account it is income, and without a to account an expense. */
export type Direction = "income" | "expense" | "move";

export function directionOf(from: string | null, to: string | null): Direction {
  return from === null ? "income" : to === null ? "expense" : "move";
}

/** The two ends of the outside world, as the cashflows name them. */
export const INCOME = "Income";
export const EXPENSES = "Expenses";

/** "Checking → Savings", with Income and Expenses for the side that has no account. */
export function routeSaid(from: string | null, to: string | null, name: (accountId: string) => string): string {
  return `${from === null ? INCOME : name(from)} → ${to === null ? EXPENSES : name(to)}`;
}
