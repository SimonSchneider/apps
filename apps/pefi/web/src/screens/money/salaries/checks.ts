// What pefigo checks before it saves a Salary or one of its parts
// (internal/model/salary.go, end_date.go, invalid_input.go). Each gives the
// reason to show next to the field, or nothing when the value can be saved.
import { type Day } from "../../../calc/day.ts";
import { validPattern } from "../../../calc/pattern.ts";
import type { Days } from "./days.ts";

export { eventError, nameError } from "../../accounts/checks.ts";

/** pefigo's DefaultSalaryRecurrence: the 25th of every month. */
export const DEFAULT_SALARY_RECURRENCE = "*-*-25";

/**
 * pefigo's checkDatePattern for a recurrence. In an Event, one that happens
 * once has no pattern but days after the Event's date, which is as good.
 */
export function recurrenceError(recurrence: string, onceOffset: number | null = null): string | undefined {
  if (recurrence === "" && onceOffset !== null) return undefined;
  return validPattern(recurrence) ? undefined : "Not a date pattern: year-month-day, each *, */n or a number, such as *-*-25. The day may be last.";
}

/** pefigo's check of a Gross Salary: its tax is looked up by kommun and församling, so both are needed. */
export function grossError(gross: boolean, kommun: string, forsamling: string): string | undefined {
  if (!gross) return undefined;
  if (kommun === "" && forsamling === "") return "A gross salary needs a kommun and a församling: its tax table is theirs.";
  if (kommun === "") return "A gross salary needs a kommun.";
  return forsamling === "" ? "A gross salary needs a församling." : undefined;
}

/** Whether a day is given. pefigo stores no date as 1970-01-01, which is day 0. */
const given = (day: Day | undefined): day is Day => day !== undefined && day !== 0;

/** pefigo's checkRequired for the first day of an amount, an adjustment or an End. */
export function startError(start: Day | undefined, what = "a start date"): string | undefined {
  return given(start) ? undefined : `It needs ${what}.`;
}

/**
 * pefigo's checkEndDate: an end is the first day something no longer applies,
 * so it has to be after the start. A Bill Amount may have none.
 */
export function endError(days: Days): string | undefined {
  if (days.end === undefined || !given(days.start)) return undefined;
  return days.end > days.start ? undefined : "The end has to be after the start: it is the first day this no longer applies.";
}

/** pefigo's checkParentalLeave: a leave needs a start and an end after it. */
export function leaveError(days: Days): { start?: string; end?: string } {
  const start = startError(days.start);
  if (start !== undefined) return { start };
  if (!given(days.end)) return { end: "It needs an end date: the first day back." };
  const end = endError(days);
  return end === undefined ? {} : { end };
}
