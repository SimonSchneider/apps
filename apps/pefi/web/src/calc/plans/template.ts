/**
 * A Transfer Template with its Event placed: a stored one, or one that a
 * Salary or a Bill makes. Its dates are days, and an account that isn't there
 * is "", as in the forecast engine.
 */
import type { Day } from "../day.ts";
import { appliesOn } from "../growth.ts";
import type { Value } from "../uncertain.ts";
import { compareNumber, compareText } from "./text.ts";

/** What a Transfer Template is made from, when it isn't a stored one. */
export interface Source {
  readonly type: "salary" | "bill";
  /** The Salary or the Bill. "" for the row that stands for a whole Bill account. */
  readonly entityId: string;
  readonly label: string;
  readonly billAccountId: string;
  readonly billAccountName: string;
  /** The stored row its recurrence is from, for an error about it. */
  readonly recurrenceRow?: string;
}

export interface Template {
  readonly id: string;
  readonly name: string;
  /** "" for income. */
  readonly from: string;
  /** "" for an expense. */
  readonly to: string;
  /** "fixed" or "percent". "" for a row that stands for a group. */
  readonly amountType: string;
  /** undefined for a row that stands for a group. */
  readonly amount: Value | undefined;
  readonly percent: number;
  readonly priority: number;
  readonly recurrence: string;
  readonly start: Day;
  /** The first day it no longer applies on: the earliest of its Ends. */
  readonly end: Day | null;
  readonly enabled: boolean;
  readonly categoryId: string | null;
  /** "" outside an Event. */
  readonly eventId: string;
  readonly source: Source | undefined;
}

/** The earlier of two ends, where null is none. */
export function earliest(a: Day | null, b: Day | null): Day | null {
  return a === null || (b !== null && b < a) ? b : a;
}

/** The earliest of some days, or null without any. */
export function firstEnd(days: readonly Day[]): Day | null {
  let end: Day | null = null;
  for (const day of days) end = earliest(end, day);
  return end;
}

/** Whether what ends on end, or never, has ended by a day. */
export function endedBy(end: Day | null, day: Day): boolean {
  return !appliesOn(day, end, day);
}

/** pefigo's sortTransferTemplates: by recurrence, priority, name and Start Date. Go's sort and JavaScript's both keep equal ones in their order. */
export function sortTemplates<T extends Template>(templates: T[]): T[] {
  return templates.sort((a, b) => compareText(a.recurrence, b.recurrence) || compareNumber(a.priority, b.priority) || compareText(a.name, b.name) || compareNumber(a.start, b.start));
}

/** Whether it repeats, and isn't charged on one day only. */
export function recurring(t: Template): boolean {
  return t.recurrence.includes("*");
}

/** The stored row a template's recurrence is from: itself, or the Salary or Bill account it is made from. */
export function recurrenceRow(t: Template): string {
  return t.source?.recurrenceRow ?? `transfer template ${t.id}`;
}
