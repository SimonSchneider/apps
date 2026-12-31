/**
 * The Transfer Schedule: every Transfer Template of the plans with the Events
 * placed, the stored ones and those that Salaries and Bills make. It decides
 * which of them apply on a day and for how much (pefigo's
 * transfer_schedule.go).
 */
import type { Day } from "../day.ts";
import { appliesOn } from "../growth.ts";
import { matches, validPattern } from "../pattern.ts";
import { mean } from "../uncertain.ts";
import { type Payment, billPayments } from "./bills.ts";
import type { Household } from "./household.ts";
import { type Plans, usesLeftOutAccount } from "./place.ts";
import { salaryTemplates, yearlyParamsOf } from "./salaries.ts";
import { type Source, type Template, recurrenceRow, recurring, sortTemplates } from "./template.ts";
import { compareNumber } from "./text.ts";

export interface Schedule {
  /** By recurrence, priority, name and Start Date. */
  readonly templates: Template[];
  /** What the Events leave out: the templates of a left-out Event, at its own date, and those that use one of its accounts. */
  readonly leftOut: Template[];
}

/** pefigo's salaryPayments: what each Salary pays, or why it can't be worked out. */
export function salaryPayments(h: Household, salaries: Plans["salaries"]): Payment[] {
  const params = yearlyParamsOf(h.stored);
  return salaries.map((salary) => {
    const source: Source = { type: "salary", entityId: salary.id, label: salary.name, billAccountId: "", billAccountName: "" };
    try {
      return { name: salary.name, eventId: salary.eventId, source, templates: salaryTemplates(salary, params, h.given), error: undefined };
    } catch (err) {
      return { name: salary.name, eventId: salary.eventId, source, templates: [], error: (err as Error).message };
    }
  });
}

/** The templates of every payment. It throws the error of the first that has one. */
function templatesOf(payments: readonly Payment[], doing: string): Template[] {
  const templates: Template[] = [];
  for (const payment of payments) {
    if (payment.error !== undefined) throw new Error(`${doing}: ${payment.error}`);
    templates.push(...payment.templates);
  }
  return templates;
}

/** pefigo's transferSchedule: the plans' templates with those of their Salaries and Bills, but those that use an account the plans leave out. */
export function scheduleOf(h: Household, plans: Plans): Schedule {
  const fromSalaries = templatesOf(salaryPayments(h, plans.salaries), "generating salary transfer templates");
  const fromBills = templatesOf(billPayments(h, plans.bills), "generating bill transfer templates");
  const templates = [...plans.templates];
  const leftOut = [...plans.leftOutTemplates];
  for (const t of [...fromSalaries, ...fromBills]) (usesLeftOutAccount(plans, t) ? leftOut : templates).push(t);
  return { templates: sortTemplates(templates), leftOut: sortTemplates(leftOut) };
}

/** pefigo's checkRecurrences: it throws for the first template whose recurrence isn't a date pattern. A forecast checks them, and a list shows them. */
export function checkRecurrences(schedule: Schedule): void {
  for (const t of schedule.templates) {
    if (!validPattern(t.recurrence)) throw new Error(`${recurrenceRow(t)} has invalid recurrence ${JSON.stringify(t.recurrence)}`);
  }
}

export type TransferState = "active" | "inactive" | "disabled";

/** A Transfer Template on a day. */
export interface Scheduled {
  readonly template: Template;
  /** What it moves when it is active on the day, and 0 otherwise. */
  amount: number;
  readonly state: TransferState;
}

export function stateOn(t: Template, day: Day): TransferState {
  if (!t.enabled) return "disabled";
  return appliesOn(t.start, t.end, day) ? "active" : "inactive";
}

/**
 * pefigo's evaluate: sets the amount of the active transfers in order,
 * starting from empty accounts. A run of transfers in one group happens at
 * the same time: a percent amount is taken of what its source account has
 * before its group. A month groups by recurrence and priority, a day by
 * priority.
 */
function evaluate(transfers: Scheduled[], byRecurrence: boolean): void {
  const before = new Map<string, number>();
  const current = new Map<string, number>();
  let recurrence: string | undefined;
  let priority = 0;
  for (const t of transfers) {
    t.amount = 0;
    if (t.state !== "active") continue;
    const tt = t.template;
    const groupRecurrence = byRecurrence ? tt.recurrence : "";
    if (recurrence === undefined || recurrence !== groupRecurrence || priority !== tt.priority) {
      recurrence = groupRecurrence;
      priority = tt.priority;
      for (const [id, balance] of current) before.set(id, balance);
    }
    if (tt.amountType === "fixed") t.amount = mean(tt.amount!);
    else if (tt.amountType === "percent") t.amount = tt.percent * (before.get(tt.from) ?? 0);
    current.set(tt.from, (current.get(tt.from) ?? 0) - t.amount);
    current.set(tt.to, (current.get(tt.to) ?? 0) + t.amount);
  }
}

/** The schedule on a day: every template in the schedule's order with its state, and its amount as one month of transfers. */
export function scheduleOn(schedule: Schedule, day: Day): Scheduled[] {
  const transfers = schedule.templates.map((template): Scheduled => ({ template, amount: 0, state: stateOn(template, day) }));
  evaluate(transfers, true);
  return transfers;
}

/** Whether a template moves money on a day: it is enabled, applies and its recurrence matches. It throws for a recurrence that isn't three parts. */
export function chargedOn(t: Template, day: Day): boolean {
  return t.enabled && appliesOn(t.start, t.end, day) && matches(t.recurrence, day);
}

/** pefigo's Charged: the templates that move money on the day, by priority, with the amounts of that day alone, as the forecast charges them. */
export function charged(on: readonly Scheduled[], day: Day): Scheduled[] {
  const list = on.filter((t) => chargedOn(t.template, day)).map((t) => ({ ...t }));
  list.sort((a, b) => compareNumber(a.template.priority, b.template.priority));
  evaluate(list, false);
  return list;
}

/** pefigo's Monthly: the active templates that repeat, as one month of transfers. */
export function monthly(on: readonly Scheduled[]): Scheduled[] {
  return on.filter((t) => t.state === "active" && recurring(t.template));
}

/** A row of the table of Transfer Templates: one template, or a group of rows. */
export interface Row extends Scheduled {
  readonly members: Row[];
}

/** pefigo's groupRow: named and placed as its first member. It spans its members' dates, is active when one of them is, disabled when all are, and its amount is their total. */
function groupRow(id: string, members: Row[]): Row {
  const first = members[0]!.template;
  let amount = 0;
  let enabled = false;
  let start = first.start;
  let end = first.end;
  let state: TransferState = "disabled";
  for (const m of members) {
    amount += m.amount;
    enabled = enabled || m.template.enabled;
    if (m.template.start < start) start = m.template.start;
    if (end !== null && (m.template.end === null || m.template.end > end)) end = m.template.end;
    if (m.state === "active" || (m.state === "inactive" && state === "disabled")) state = m.state;
  }
  const template: Template = { id, name: first.name, from: first.from, to: first.to, amountType: "", amount: undefined, percent: 0, priority: first.priority, recurrence: first.recurrence, start, end, enabled, categoryId: first.categoryId, eventId: first.eventId, source: first.source };
  return { template, amount, state, members };
}

/**
 * pefigo's Rows. The templates that share a name, priority, recurrence,
 * accounts, Event and the Salary or Bill they are made from are one group,
 * and the Bills of a Bill account are one group of those rows.
 */
export function rows(on: readonly Scheduled[]): Row[] {
  const groups = new Map<string, Row[]>();
  for (const t of on) {
    const tt = t.template;
    const key = JSON.stringify([tt.name, tt.priority, tt.recurrence, tt.from, tt.to, tt.eventId, tt.source?.type ?? "", tt.source?.entityId ?? ""]);
    const members = groups.get(key);
    const row: Row = { ...t, members: [] };
    if (members === undefined) groups.set(key, [row]);
    else members.push(row);
  }
  const grouped: Row[] = [];
  for (const members of groups.values()) grouped.push(members.length === 1 ? members[0]! : groupRow(`group-${members[0]!.template.id}`, members));
  return foldBillAccounts(grouped);
}

/** pefigo's foldBillAccounts: the rows of each Bill account's Bills in one group, named after the Bill account, where its first Bill was. */
function foldBillAccounts(list: Row[]): Row[] {
  const bills = new Map<string, Row[]>();
  for (const row of list) {
    const source = row.template.source;
    if (source?.type !== "bill") continue;
    const members = bills.get(source.billAccountId);
    if (members === undefined) bills.set(source.billAccountId, [row]);
    else members.push(row);
  }
  const folded: Row[] = [];
  for (const row of list) {
    const source = row.template.source;
    if (source?.type !== "bill") {
      folded.push(row);
      continue;
    }
    const members = bills.get(source.billAccountId);
    if (members === undefined) continue;
    bills.delete(source.billAccountId);
    const group = groupRow(`bill-account-${source.billAccountId}`, members);
    folded.push({
      ...group,
      template: { ...group.template, name: source.billAccountName, categoryId: null, source: { type: "bill", entityId: "", label: source.billAccountName, billAccountId: source.billAccountId, billAccountName: "" } },
    });
  }
  return folded;
}

/** A Salary or a Bill of an unplanned Event whose payments can't be worked out, and why. */
export interface Unavailable {
  readonly name: string;
  readonly eventId: string;
  readonly source: Source;
  readonly reason: string;
}

/**
 * pefigo's unplannedPayments: what the Salaries and Bills of unplanned Events
 * would pay and charge, each as the plans of its Event show it and in its
 * Event, and those that can't be worked out. They count in nothing.
 */
export function unplannedPayments(h: Household): { templates: Template[]; unavailable: Unavailable[] } {
  const own = h.ownDates();
  const salaries: Plans["salaries"] = [];
  for (const salary of own.salaries) {
    const shown = h.shownBy(salary.eventId);
    const paid = shown.plans.salaries.find((s) => s.id === salary.id);
    if (paid !== undefined && !shown.inBaseline) salaries.push(paid);
  }
  const bills: Plans["bills"] = [];
  for (const bill of own.bills) {
    const shown = h.shownBy(bill.eventId);
    const charged = shown.plans.bills.find((b) => b.id === bill.id);
    if (charged !== undefined && !shown.inBaseline) bills.push(charged);
  }
  const templates: Template[] = [];
  const unavailable: Unavailable[] = [];
  for (const payment of [...salaryPayments(h, salaries), ...billPayments(h, bills)]) {
    if (payment.error !== undefined) unavailable.push({ name: payment.name, eventId: payment.eventId, source: payment.source, reason: payment.error });
    else for (const t of payment.templates) templates.push({ ...t, eventId: payment.eventId });
  }
  return { templates: sortTemplates(templates), unavailable };
}
