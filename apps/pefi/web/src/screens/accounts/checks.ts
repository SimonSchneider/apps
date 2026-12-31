// What pefigo checks before it saves an account, a growth model or a balance
// (internal/model/account.go, growth_model.go, snapshot.go, startup_shares.go,
// invalid_input.go). Each gives the reason to show next to the field, or
// nothing when the value can be saved.
import { type Day } from "../../calc/day.ts";
import { validPattern } from "../../calc/pattern.ts";
import { formatPercent } from "../../calc/percent.ts";

/** pefigo's checkRequired for a name: one is needed. Spaces alone are a name to pefigo, but not here. */
export function nameError(name: string): string | undefined {
  return name.trim() === "" ? "It needs a name." : undefined;
}

/**
 * pefigo's cashFlowError: growth is paid out on the days of a date pattern, to
 * the account itself or to another one. Another account needs such days, and
 * the days have to be a date pattern.
 */
export function payoutError(pattern: string, payoutTo: string | null): string | undefined {
  if (pattern === "") return payoutTo ? "Paying out to another account needs the days to pay out on." : undefined;
  return validPattern(pattern) ? undefined : "Not a date pattern: year-month-day, each *, */n or a number, such as *-*-25. The day may be last.";
}

/** pefigo's fractionOrDefault: a Startup Share account's tax rate and valuation discount are within 0 and 100 %. */
export function fractionError(what: string, fraction: number): string | undefined {
  return fraction >= 0 && fraction <= 1 ? undefined : `${what} ${formatPercent(fraction)}% is not within 0–100%.`;
}

/** What a Startup Share account has when nothing was said: pefigo's DefaultStartupShareTaxRate and DefaultValuationDiscount. */
export const STARTUP_DEFAULTS = { taxRate: 0.15, valuationDiscount: 0.5 };

export const GROWTH_MODELS = ["fixed", "lognormal"] as const;

/** pefigo's checkOneOf for a growth model's type. */
export function modelError(model: string): string | undefined {
  return (GROWTH_MODELS as readonly string[]).includes(model) ? undefined : `Growth model type "${model}" is not fixed or lognormal.`;
}

/**
 * pefigo's checks of a growth model's dates, as days: it needs a start, which
 * day 0 is not (1970-01-01 is how "no date" is stored), and an end has to be
 * after the start, since the end is the first day it no longer applies.
 */
export function periodError(start: Day | undefined, end: Day | null): { start?: string; end?: string } {
  if (start === undefined || start === 0) return { start: "It needs a start date." };
  if (end !== null && end <= start) return { end: "The end has to be after the start: it is the first day this no longer applies." };
  return {};
}

/** pefigo's eventDate: the Event that something is put in has to exist. */
export function eventError(eventId: string | null, known: (id: string) => boolean): string | undefined {
  return eventId === null || known(eventId) ? undefined : "That Event no longer exists.";
}

/** pefigo's checkSnapshot: a balance needs an account and a date, which day 0 is not. */
export function balanceError(accountId: string | null, day: Day | undefined): string | undefined {
  if (!accountId) return "A balance needs an account.";
  if (day === undefined || day === 0) return "A balance needs a date.";
  return undefined;
}
