/**
 * Salaries: what a Salary pays as Transfer Templates, and the Salary Segments
 * of a Gross Salary, each with its Net Salary, Pension Contribution and
 * Salary Breakdown (pefigo's salary.go).
 */
import { type Day, dateOf, parts } from "../day.ts";
import { fullLeaveBreakdown } from "../leave.ts";
import { itp1Pension } from "../pension.ts";
import { type Adjustments, type Breakdown, salaryBreakdown } from "../salary.ts";
import { type TaxedBy, type TaxTable, taxTableFor } from "../tax.ts";
import { type Value, mapped, mean } from "../uncertain.ts";
import { type Ways, waysOf } from "../ways.ts";
import type { Given } from "./given.ts";
import type { Household } from "./household.ts";
import type { PlanSalary } from "./place.ts";
import type { Stored } from "./stored.ts";
import { dayOrZero } from "./stored.ts";
import { type Source, type Template, earliest, endedBy, firstEnd } from "./template.ts";

/** The yearly parameters, in the order of the day they apply from. */
export interface YearlyParams {
  readonly from: Day;
  readonly inkomstbasbelopp: number;
  readonly prisbasbelopp: number;
  readonly schablonRanta: number;
  readonly fribelopp: number;
}

export function yearlyParamsOf(stored: Stored): YearlyParams[] {
  return stored.yearlyParams.map((p) => ({ from: dayOrZero(p.start), inkomstbasbelopp: p.inkomstbasbelopp ?? 0, prisbasbelopp: p.prisbasbelopp ?? 0, schablonRanta: p.schablonranta ?? 0, fribelopp: p.iskFribelopp ?? 0 }));
}

/** The value of the last row that applies from the day or before, and 0 before the first. */
function activeOn(params: readonly YearlyParams[], day: Day, value: (p: YearlyParams) => number): number {
  let active = 0;
  for (const p of params) if (p.from <= day) active = value(p);
  return active;
}

/** A Salary Breakdown with the Pension Contribution, which is null where there's no inkomstbasbelopp. */
export interface SegmentBreakdown extends Breakdown {
  pensionContribution: number | null;
}

/** A Salary Segment of a Gross Salary: from its start up to its end, the Salary pays its Net Salary and Pension Contribution on each recurrence. */
export interface Segment {
  readonly start: Day;
  readonly end: Day | null;
  readonly net: Value;
  /** undefined in a segment without an inkomstbasbelopp: it pays none. */
  readonly pension: Value | undefined;
  /** Of the mean Salary Amount. */
  readonly breakdown: SegmentBreakdown;
  /** The Tax Table it is taxed by. */
  readonly taxedBy: TaxedBy;
}

/** The first day a Salary pays nothing, or null. */
export function salaryEnd(salary: PlanSalary): Day | null {
  return firstEnd(salary.ends.map((e) => e.day));
}

/** pefigo's segmentStartDates: the first Salary Amount's start and every later day that the amount, an adjustment, a parental leave or the yearly parameters change. */
function segmentStarts(salary: PlanSalary, params: readonly YearlyParams[]): Day[] {
  if (salary.amounts.length === 0) return [];
  let first = salary.amounts[0]!.start;
  for (const amount of salary.amounts) first = Math.min(first, amount.start);
  const end = salaryEnd(salary);
  const days = new Set<Day>();
  const add = (day: Day) => {
    if (day >= first && !endedBy(end, day)) days.add(day);
  };
  for (const amount of salary.amounts) add(amount.start);
  for (const adjustment of salary.adjustments) add(adjustment.from);
  for (const leave of salary.partialLeaves) {
    add(leave.start);
    add(leave.end);
  }
  for (const leave of salary.fullLeaves) {
    add(leave.start);
    add(leave.end);
  }
  for (const p of params) add(p.from);
  return [...days].sort((a, b) => a - b);
}

/**
 * pefigo's breakdownOn: the breakdown of a monthly gross in the segment that
 * starts on a day. It throws for a month of full parental leave whose tax
 * isn't known: the table has no column 5.
 */
function breakdownOn(salary: PlanSalary, day: Day, params: readonly YearlyParams[], tax: TaxTable, ways: Ways): (gross: number) => Breakdown {
  const prisbasbelopp = activeOn(params, day, (p) => p.prisbasbelopp);
  const full = salary.fullLeaves.find((l) => l.start <= day && day < l.end);
  if (full !== undefined) {
    // A month of full parental leave has what Försäkringskassan pays. pefigo takes no tax off it. Here it is taxed as föräldrapenning is,
    // by column 5 of the table that the Salary's other months of the year are taxed by.
    const benefit = ways.fullLeaveUntaxed ? undefined : tax.benefit();
    return (gross) => fullLeaveBreakdown(gross, full.sjukDaysPerWeek, prisbasbelopp, benefit);
  }
  let vacationDays = 0;
  let sickDaysPerOccasion = 0;
  let sickOccasions = 0;
  let vabDays = 0;
  for (const a of salary.adjustments) {
    if (a.from <= day) {
      vacationDays = a.vacationDays;
      sickDaysPerOccasion = a.sickDays;
      sickOccasions = a.sickOccasions;
      vabDays = a.vabDays;
    }
  }
  const partial = salary.partialLeaves.find((l) => l.start <= day && day < l.end);
  const adjustments: Adjustments = {
    vacationDays,
    sickDaysPerOccasion,
    sickOccasions,
    vabDays,
    parentalSjukDays: partial?.sjukDays ?? 0,
    parentalLagstaDays: partial?.lagstaDays ?? 0,
    parentalSkippedWorkDays: partial?.skippedDays ?? 0,
    prisbasbelopp,
  };
  return (gross) => salaryBreakdown(gross, adjustments, tax.lookup);
}

/**
 * pefigo's segment: the Salary Segments of a Gross Salary. It throws without
 * a kommun and församling, without tax data for a segment's year or the year
 * before, and without the tax on föräldrapenning for a segment of full
 * parental leave.
 */
export function segmentsOf(salary: PlanSalary, params: readonly YearlyParams[], given: Given): Segment[] {
  const starts = segmentStarts(salary, params);
  if (starts.length === 0) return [];
  if (salary.kommun === "" || salary.forsamling === "") throw new Error("no kommun and församling to look up its tax in");
  const thisYear = parts(given.today).year;
  const taxes = new Map<number, TaxTable>();
  const ways = waysOf(given);
  const end = salaryEnd(salary);
  return starts.map((day, i) => {
    const year = parts(day).year;
    let tax = taxes.get(year);
    if (tax === undefined) taxes.set(year, (tax = taxTableFor({ kommun: salary.kommun, forsamling: salary.forsamling, churchMember: salary.church }, year, thisYear, given.tax)));
    const breakdown = breakdownOn(salary, day, params, tax, ways);
    // The Salary Amount of the day: the last of those that have started.
    let gross!: Value;
    for (const amount of salary.amounts) if (amount.start <= day) gross = amount.value;
    const inkomstbasbelopp = activeOn(params, day, (p) => p.inkomstbasbelopp);
    const grossMean = mean(gross);
    return {
      start: day,
      end: i + 1 < starts.length ? starts[i + 1]! : end,
      net: mapped([gross], (s) => breakdown(s.sample(gross)).netMonthly),
      pension: inkomstbasbelopp === 0 ? undefined : mapped([gross], (s) => itp1Pension(s.sample(gross), inkomstbasbelopp)),
      breakdown: { ...breakdown(grossMean), pensionContribution: inkomstbasbelopp === 0 ? null : itp1Pension(grossMean, inkomstbasbelopp) },
      taxedBy: tax.taxedBy,
    };
  });
}

/** A Gross Salary's segments, or why they can't be worked out. undefined for a net Salary. */
export type Segmented = { readonly segments: Segment[] } | { readonly error: string } | undefined;

export function segmented(salary: PlanSalary, params: readonly YearlyParams[], given: Given): Segmented {
  if (!salary.gross) return undefined;
  try {
    return { segments: segmentsOf(salary, params, given) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/**
 * pefigo's GenerateTransferTemplates: each Salary Amount of a net Salary, and
 * each segment's Net Salary and Pension Contribution of a Gross Salary. It
 * throws for a Gross Salary whose Net Salary is unknown.
 */
export function salaryTemplates(salary: PlanSalary, params: readonly YearlyParams[], given: Given): Template[] {
  const source: Source = { type: "salary", entityId: salary.id, label: salary.name, billAccountId: "", billAccountName: "", recurrenceRow: `salary ${salary.id}` };
  const template = (id: string, name: string, to: string, amount: Value, start: Day, end: Day | null): Template => ({
    id,
    name,
    from: "",
    to,
    amountType: "fixed",
    amount,
    percent: 0,
    priority: salary.priority,
    recurrence: salary.recurrence,
    start,
    end,
    enabled: salary.enabled,
    categoryId: salary.categoryId,
    eventId: "",
    source,
  });
  const templates: Template[] = [];
  const end = salaryEnd(salary);
  if (!salary.gross) {
    for (const [i, amount] of salary.amounts.entries()) {
      if (endedBy(end, amount.start)) break;
      const next = salary.amounts[i + 1];
      templates.push(template(`salary:${amount.id}`, salary.name, salary.to, amount.value, amount.start, next ? earliest(end, next.start) : end));
    }
    return templates;
  }
  const result = segmented(salary, params, given)!;
  if ("error" in result) throw new Error(`salary ${JSON.stringify(salary.name)}: ${result.error}`);
  for (const [i, segment] of result.segments.entries()) templates.push(template(`salary:${salary.id}:${i}`, salary.name, salary.to, segment.net, segment.start, segment.end));
  if (salary.pension !== "") {
    for (const [i, segment] of result.segments.entries()) {
      if (segment.pension !== undefined) templates.push(template(`salary-pension:${salary.id}:${i}`, `${salary.name} (pension)`, salary.pension, segment.pension, segment.start, segment.end));
    }
  }
  return templates;
}

/** One Salary Segment as a page shows it. */
export interface SalarySegment {
  start: string;
  end: string | null;
  /** The mean Net Salary a month. */
  netSalary: number;
  /** The mean Pension Contribution a month. null where there's no inkomstbasbelopp. */
  pensionContribution: number | null;
  breakdown: SegmentBreakdown;
  /** Which Tax Table it is taxed by, and of which year. */
  taxedBy: TaxedBy;
}

/** A Salary as its pages show it: paid as the Baseline pays it, or for a Salary of an unplanned Event, as it would be with that Event planned. */
export interface SalaryShown {
  id: string;
  name: string;
  /** false for a Salary of an unplanned Event. */
  inBaseline: boolean;
  gross: boolean;
  /** The mean of the Salary Amount it is paid by today. 0 before the first and after its end. */
  currentAmount: number;
  /** The first day it pays nothing. */
  end: string | null;
  /** The segments of a Gross Salary. null for a net Salary, and when they can't be worked out. */
  segments: SalarySegment[] | null;
  /** Why the segments can't be worked out, such as tax data that is missing. */
  segmentsError: string | null;
  /** The index of the segment today is in. */
  currentSegment: number | null;
}

/** Every Salary, by name and ID (pefigo's loadSalaries). */
export function salaries(h: Household): SalaryShown[] {
  const params = yearlyParamsOf(h.stored);
  const today = h.today;
  return h.ownDates().salaries.map((own) => {
    const shown = h.shownBy(own.eventId);
    // Its Event's plans place every Salary they show.
    const paid = shown.plans.salaries.find((s) => s.id === own.id)!;
    const end = salaryEnd(paid);
    let currentAmount = 0;
    if (!endedBy(end, today)) {
      let current: { start: Day; value: Value } | undefined;
      for (const amount of paid.amounts) if (amount.start <= today && (current === undefined || amount.start >= current.start)) current = amount;
      if (current !== undefined) currentAmount = mean(current.value);
    }
    const result = segmented(paid, params, h.given);
    const segments = result !== undefined && "segments" in result ? result.segments : null;
    const currentSegment = segments?.findIndex((s) => s.start <= today && (s.end === null || today < s.end)) ?? -1;
    return {
      id: own.id,
      name: own.name,
      inBaseline: shown.inBaseline,
      gross: own.gross,
      currentAmount,
      end: end === null ? null : dateOf(end),
      segments:
        segments?.map((s) => ({
          start: dateOf(s.start),
          end: s.end === null ? null : dateOf(s.end),
          netSalary: mean(s.net),
          pensionContribution: s.pension === undefined ? null : mean(s.pension),
          breakdown: s.breakdown,
          taxedBy: s.taxedBy,
        })) ?? null,
      segmentsError: result !== undefined && "error" in result ? result.error : null,
      currentSegment: currentSegment < 0 ? null : currentSegment,
    };
  });
}
