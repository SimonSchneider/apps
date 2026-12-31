// What pefigo checks before it saves a Transfer Template or one of its Ends
// (internal/model/transfer_template.go, invalid_input.go), and what its form
// does with a transfer that is charged once. Each check gives the reason to
// show next to the field, or nothing when the value can be saved.
import { type Day, dateOf, dayOf } from "../../../calc/day.ts";
import { validPattern } from "../../../calc/pattern.ts";
import { oneDate } from "../../../ui/edit.ts";

export { eventError, nameError } from "../../accounts/checks.ts";

export const AMOUNT_TYPES = ["fixed", "percent"] as const;

/** pefigo's checkOneOf for the amount type. */
export function amountTypeError(type: string): string | undefined {
  return (AMOUNT_TYPES as readonly string[]).includes(type) ? undefined : `Transfer template amount type "${type}" is not fixed or percent.`;
}

/** pefigo's checkRequired for the Start Date, as a day: day 0 (1970-01-01) is how no date is stored. In an Event, no date is the Event's own. */
export function startError(day: Day | undefined): string | undefined {
  return day === undefined || day === 0 ? "It needs a start date." : undefined;
}

/** The same for an End's date. An End on or before the Start isn't refused, as in pefigo: the two may be in different Events. */
export function endError(day: Day | undefined): string | undefined {
  return day === undefined || day === 0 ? "An End needs a date." : undefined;
}

/**
 * pefigo's checkDatePattern for the recurrence. In an Event, a transfer that
 * is charged once has no pattern but the days after the Event's date.
 */
export function recurrenceError(next: { recurrence: string; onceOffset: number | null }, inEvent: boolean): string | undefined {
  if (inEvent && next.recurrence === "" && next.onceOffset !== null) return undefined;
  return validPattern(next.recurrence) ? undefined : "Not a date pattern: year-month-day, each *, */n or a number, such as *-*-25. The day may be last.";
}

// ---- charged once -------------------------------------------------------------

/** The fields of a transfer that say when it is charged. */
export interface Schedule {
  recurrence: string;
  onceOffset: number | null;
  start: string;
  startOffset: number | null;
  event: string | null;
}

/** The day a transfer is charged once on: as a day since 1970, or in an Event as days after its date. undefined for one that recurs. */
function onceDay(t: Schedule): number | undefined {
  if (t.event !== null) return t.recurrence === "" && t.onceOffset !== null ? t.onceOffset : undefined;
  return oneDate(t.recurrence);
}

/** The Start in the same terms. undefined without one. */
function startDay(t: Schedule): number | undefined {
  if (t.event !== null) return t.startOffset ?? 0;
  return t.start === "" || dayOf(t.start) === 0 ? undefined : dayOf(t.start);
}

/**
 * Whether it is charged once, on its Start. pefigo's form shows the
 * recurrence of such a transfer as empty and has only the Start, so that the
 * two stay one day. Here it is the day that "Once" has, and there is no Start
 * next to it.
 */
export function onceOnStart(t: Schedule): boolean {
  const once = onceDay(t);
  return once !== undefined && once === startDay(t);
}

/**
 * What to store when the recurrence field wrote `fields`. As in pefigo, a
 * transfer that becomes one that is charged once is charged on its Start, and
 * the day of one that is charged on its Start moves the Start with it. With
 * no Start yet, the Start is that day.
 */
export function recurrenceWritten(t: Schedule, fields: { recurrence?: string; onceOffset?: number | null }): Partial<Schedule> {
  const next: Schedule = { ...t, ...fields };
  const once = onceDay(next);
  if (once === undefined) return fields;
  const inEvent = t.event !== null;
  const start = startDay(t);
  const day = (d: number): Partial<Schedule> => (inEvent ? { onceOffset: d } : { recurrence: dateOf(d) });
  const starts = (d: number): Partial<Schedule> => (inEvent ? { startOffset: d } : { start: dateOf(d) });
  const changed = (written: Partial<Schedule>): Partial<Schedule> => Object.fromEntries(Object.entries({ ...fields, ...written }).filter(([name, value]) => t[name as keyof Schedule] !== value));
  if (onceDay(t) === undefined && start !== undefined) return changed(day(start));
  if (start === undefined || onceOnStart(t)) return changed(starts(once));
  return fields;
}
