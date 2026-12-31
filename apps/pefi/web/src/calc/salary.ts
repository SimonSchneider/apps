/**
 * A monthly gross salary and what it becomes: the vacation supplement on top,
 * the deductions for sick leave, VAB and partial parental leave, then tax.
 * All amounts are per month, and averaged over the year.
 */
import { min } from "./gonum.ts";
import { partialLeaveDeduction } from "./leave.ts";
import type { TaxLookup } from "./tax.ts";

export const WORKING_DAYS_PER_YEAR = 260;

/** How much someone is away from work in a year, and the prisbasbelopp that caps what they get for it. */
export interface Adjustments {
  vacationDays: number;
  sickDaysPerOccasion: number;
  sickOccasions: number;
  vabDays: number;
  /** Days of partial parental leave at sjukpenningnivå. */
  parentalSjukDays: number;
  /** Days of partial parental leave at lägstanivå. */
  parentalLagstaDays: number;
  /** Work days without salary for partial parental leave. */
  parentalSkippedWorkDays: number;
  prisbasbelopp: number;
}

export const NO_ADJUSTMENTS: Adjustments = {
  vacationDays: 0,
  sickDaysPerOccasion: 0,
  sickOccasions: 0,
  vabDays: 0,
  parentalSjukDays: 0,
  parentalLagstaDays: 0,
  parentalSkippedWorkDays: 0,
  prisbasbelopp: 0,
};

/** A month's salary, item by item. */
export interface Breakdown {
  grossMonthly: number;
  vacationSupplement: number;
  sickPayDeduction: number;
  vabDeduction: number;
  partialParentalDeduction: number;
  adjustedGross: number;
  tax: number;
  netMonthly: number;
  /** A month of full parental leave has only what Försäkringskassan pays. */
  isFullParentalLeave: boolean;
  fkSjukCompensation: number;
}

/** Semesterdagstillägg: each vacation day adds 0.8 % of a month's salary. */
export function vacationSupplement(monthlyGross: number, vacationDays: number): number {
  return (monthlyGross * 0.008 * vacationDays) / 12;
}

/** What sick leave costs: the first day of each occasion is without pay (karensdag), and the others have 80 % of the salary up to 10 prisbasbelopp a year. */
export function sickPayDeduction(monthlyGross: number, daysPerOccasion: number, occasions: number, prisbasbelopp: number): number {
  if (occasions === 0 || daysPerOccasion === 0) return 0;
  const annual = monthlyGross * 12;
  const capped = min(annual, 10 * prisbasbelopp);
  const daily = annual / WORKING_DAYS_PER_YEAR;
  const cappedDaily = capped / WORKING_DAYS_PER_YEAR;
  const sjuklonDays = occasions * (daysPerOccasion - 1);
  const annualLoss = occasions * daily + sjuklonDays * (daily - cappedDaily * 0.8);
  return annualLoss / 12;
}

/** What VAB costs: no salary for those days, and from Försäkringskassan 80 % of the SGI, which is 97 % of the salary up to 10 prisbasbelopp a year. */
export function vabDeduction(monthlyGross: number, vabDays: number, prisbasbelopp: number): number {
  if (vabDays === 0) return 0;
  const annual = monthlyGross * 12;
  const daily = annual / WORKING_DAYS_PER_YEAR;
  const annualLoss = vabDays * daily;
  const sgi = min(annual * 0.97, 10 * prisbasbelopp);
  const dailyFk = (sgi * 0.8) / 365;
  const annualFk = vabDays * dailyFk;
  return (annualLoss - annualFk) / 12;
}

/** The gross after the supplement and the deductions, before tax. */
export function adjustedGross(monthlyGross: number, adjustments: Adjustments): number {
  return adjust(monthlyGross, adjustments).adjustedGross;
}

function adjust(monthlyGross: number, a: Adjustments): Breakdown {
  const supplement = vacationSupplement(monthlyGross, a.vacationDays);
  const sick = sickPayDeduction(monthlyGross, a.sickDaysPerOccasion, a.sickOccasions, a.prisbasbelopp);
  const vab = vabDeduction(monthlyGross, a.vabDays, a.prisbasbelopp);
  const parental = partialLeaveDeduction(monthlyGross, a.parentalSjukDays, a.parentalLagstaDays, a.parentalSkippedWorkDays, a.prisbasbelopp);
  return {
    grossMonthly: monthlyGross,
    vacationSupplement: supplement,
    sickPayDeduction: sick,
    vabDeduction: vab,
    partialParentalDeduction: parental,
    adjustedGross: monthlyGross + supplement - sick - vab - parental,
    tax: 0,
    netMonthly: 0,
    isFullParentalLeave: false,
    fkSjukCompensation: 0,
  };
}

/** The whole breakdown of a month with salary: adjusted, then taxed by the table. */
export function salaryBreakdown(monthlyGross: number, adjustments: Adjustments, tax: TaxLookup): Breakdown {
  const breakdown = adjust(monthlyGross, adjustments);
  breakdown.tax = tax(breakdown.adjustedGross);
  breakdown.netMonthly = breakdown.adjustedGross - breakdown.tax;
  return breakdown;
}
