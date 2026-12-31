/**
 * The Transfer Templates as their page lists them: the Baseline's schedule as
 * of today in rows, a month's income and expenses, and apart from them what
 * the Events leave out (pefigo's GetTransferTemplatesPageData).
 */
import { dateOf } from "../day.ts";
import { mean } from "../uncertain.ts";
import type { Household } from "./household.ts";
import { type Row, type Scheduled, type TransferState, monthly, rows, unplannedPayments } from "./schedule.ts";
import { type Source, type Template, sortTemplates } from "./template.ts";

/** What a Transfer Template is made from, when it isn't a stored one. */
export interface SourceShown {
  type: "salary" | "bill";
  /** The Salary or the Bill. null for the row of a whole Bill account. */
  id: string | null;
  label: string;
  billAccount: string | null;
  billAccountName: string;
}

export interface TemplateShown {
  /** A stored template's own ID. One that a Salary or a Bill makes has salary:<Salary Amount>, salary:<Salary>:<segment>, salary-pension:<Salary>:<segment> or bill:<Bill>:<Bill Amount>, counted from 0, and a group group-<its first member> or bill-account-<Bill account>. */
  id: string;
  name: string;
  /** null for income. */
  from: string | null;
  /** null for an expense. */
  to: string | null;
  /** "fixed" or "percent". "" for a group. */
  amountType: string;
  /** The mean of the fixed amount. 0 for a group. */
  amountFixed: number;
  percent: number;
  priority: number;
  recurrence: string;
  start: string;
  /** The first day it no longer applies on. */
  end: string | null;
  enabled: boolean;
  category: string | null;
  event: string | null;
  source: SourceShown | null;
}

export interface RowShown extends TemplateShown {
  /** What it moves in a month as of today: 0 unless it is active. A group's is the total of its members. */
  amount: number;
  state: TransferState;
  /** The rows of a group. Empty for a single template. */
  members: RowShown[];
}

export interface LeftOut extends TemplateShown {
  /** "event" for a template of an unplanned Event, and "account" for one that moves money from or to an account of one. */
  reason: "event" | "account";
}

export interface UnavailableShown {
  name: string;
  event: string | null;
  source: SourceShown;
  reason: string;
}

export interface TransferTemplates {
  rows: RowShown[];
  /** The active templates that repeat, in the schedule's order, each with what it moves in a month. */
  monthly: { id: string; amount: number }[];
  monthlyIncome: number;
  monthlyExpenses: number;
  /** What the Events leave out of the Baseline, at their Events' own dates. They count in nothing. */
  leftOut: LeftOut[];
  /** The Salaries and Bills of unplanned Events whose payments can't be worked out. */
  unavailable: UnavailableShown[];
}

const orNull = (id: string): string | null => (id === "" ? null : id);

export function sourceShown(source: Source): SourceShown {
  return { type: source.type, id: orNull(source.entityId), label: source.label, billAccount: orNull(source.billAccountId), billAccountName: source.billAccountName };
}

export function templateShown(t: Template): TemplateShown {
  return {
    id: t.id,
    name: t.name,
    from: orNull(t.from),
    to: orNull(t.to),
    amountType: t.amountType,
    amountFixed: t.amount === undefined ? 0 : mean(t.amount),
    percent: t.percent,
    priority: t.priority,
    recurrence: t.recurrence,
    start: dateOf(t.start),
    end: t.end === null ? null : dateOf(t.end),
    enabled: t.enabled,
    category: t.categoryId,
    event: orNull(t.eventId),
    source: t.source === undefined ? null : sourceShown(t.source),
  };
}

function rowShown(row: Row): RowShown {
  return { ...templateShown(row.template), amount: row.amount, state: row.state, members: row.members.map(rowShown) };
}

/** The page of Transfer Templates. It throws when a Salary or a Bill of the Baseline can't be worked out. */
export function transferTemplates(h: Household): TransferTemplates {
  let on: readonly Scheduled[];
  try {
    on = h.scheduleToday();
  } catch (err) {
    throw new Error(`loading transfer schedule: ${(err as Error).message}`);
  }
  const month = monthly(on);
  let monthlyIncome = 0;
  let monthlyExpenses = 0;
  for (const t of month) {
    if (t.template.from === "") monthlyIncome += t.amount;
    else if (t.template.to === "") monthlyExpenses -= t.amount;
  }
  const unplanned = unplannedPayments(h);
  const unplannedEvents = new Set(h.events.filter((e) => !e.planned).map((e) => e.id));
  const leftOut = sortTemplates([...h.schedule().leftOut, ...unplanned.templates]);
  return {
    rows: rows(on).map(rowShown),
    monthly: month.map((t) => ({ id: t.template.id, amount: t.amount })),
    monthlyIncome,
    monthlyExpenses,
    leftOut: leftOut.map((t) => ({ ...templateShown(t), reason: unplannedEvents.has(t.eventId) ? "event" : "account" })),
    unavailable: unplanned.unavailable.map((u) => ({ name: u.name, event: orNull(u.eventId), source: sourceShown(u.source), reason: u.reason })),
  };
}
