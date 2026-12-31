// The days a dated part is on: a Salary's amounts, adjustments, parental
// leaves and Ends, and a Bill's amounts and Ends, each at its own Event's date,
// as its form edits it (pefigo's placeDate).
import type { Row } from "platform/sync/store.ts";
import { type Day, dayOf } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";
import { eventDates } from "../../../ui/edit.ts";
import { eventDay } from "../../../calc/plans/index.ts";

/** The kinds of dated part that Money has. */
export type PartType = "salaryAmount" | "salaryAdjustment" | "partialLeave" | "fullLeave" | "salaryEnd" | "billAmount" | "billEnd";

/** The first day a part applies on, and the first day it no longer does. undefined for a day that isn't given. */
export interface Days {
  start: Day | undefined;
  end: Day | undefined;
}

const isDate = (text: unknown): text is string => typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text);

/** The names of the fields that hold a part's first day and, if it has one, its last: the date, and the days after its Event. */
export function dateFields(type: PartType): { first: readonly [string, string]; end: readonly [string, string] | undefined } {
  const dates = eventDates[type]!;
  return { first: dates.first!, end: dates.end };
}

/**
 * The days of a part as it is stored. In an Event they are days after the
 * Event's date, and a first day that isn't given is the Event's own. Outside
 * one, a part without a start has none: pefigo stores that as 1970-01-01.
 */
export function daysOf(book: Book, type: PartType, part: object): Days {
  const values = part as Record<string, unknown>;
  const { first, end } = dateFields(type);
  if (typeof values["event"] === "string") {
    const at = eventDay(book, values["event"]);
    const offset = (name: string) => (typeof values[name] === "number" ? (values[name] as number) : undefined);
    const last = end && offset(end[1]);
    return { start: at + (offset(first[1]) ?? 0), end: last === undefined ? undefined : at + last };
  }
  const day = (name: string) => (isDate(values[name]) ? dayOf(values[name] as string) : undefined);
  return { start: day(first[0]), end: end && day(end[0]) };
}

/** The days of a stored part. */
export function placedDays(book: Book, row: Row<PartType>): Days {
  return daysOf(book, row.type, row);
}
