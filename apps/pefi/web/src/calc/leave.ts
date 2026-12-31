/**
 * Parental leave: what a month's salary loses when some days of the year are
 * föräldraledighet, and what Försäkringskassan pays for a month of nothing
 * else. Föräldrapenning at sjukpenningnivå is 80 % of the SGI, which is 97 %
 * of the salary up to 10 prisbasbelopp a year.
 */
import { min } from "./gonum.ts";
import type { Breakdown } from "./salary.ts";
import type { TaxLookup } from "./tax.ts";

export const LAGSTANIVA_PER_DAY = 180;

const WORKING_DAYS_PER_YEAR = 260;

/**
 * What partial parental leave costs a month: the salary of the work days
 * skipped, less the föräldrapenning for the days at sjukpenningnivå and at
 * lägstanivå. All days are per year. It is negative when the föräldrapenning
 * is more than the salary lost.
 */
export function partialLeaveDeduction(monthlyGross: number, sjukDays: number, lagstaDays: number, skippedWorkDays: number, prisbasbelopp: number): number {
  if (skippedWorkDays === 0 && sjukDays === 0 && lagstaDays === 0) return 0;
  const annual = monthlyGross * 12;
  const daily = annual / WORKING_DAYS_PER_YEAR;
  const salaryLoss = skippedWorkDays * daily;
  const sgi = min(annual * 0.97, 10 * prisbasbelopp);
  const sjuk = (sjukDays * sgi * 0.8) / 365;
  const lagsta = lagstaDays * LAGSTANIVA_PER_DAY;
  return (salaryLoss - sjuk - lagsta) / 12;
}

/** What Försäkringskassan pays a month during full parental leave, with that many days a week at sjukpenningnivå. */
export function fullLeaveCompensation(monthlyGross: number, sjukDaysPerWeek: number, prisbasbelopp: number): number {
  const annual = monthlyGross * 12;
  const sgi = min(annual * 0.97, 10 * prisbasbelopp);
  const dailyRate = (sgi * 0.8) / 365;
  const daysPerYear = (sjukDaysPerWeek / 7) * 365;
  return (daysPerYear * dailyRate) / 12;
}

/**
 * The breakdown of a month of full parental leave: no salary, only the
 * compensation, less the tax on it. `tax` is the tax on föräldrapenning, which
 * is column 5 of the Salary's Tax Table. Without it, the compensation is the
 * net pay as it is, which is how pefigo counts.
 */
export function fullLeaveBreakdown(monthlyGross: number, sjukDaysPerWeek: number, prisbasbelopp: number, tax?: TaxLookup): Breakdown {
  const compensation = fullLeaveCompensation(monthlyGross, sjukDaysPerWeek, prisbasbelopp);
  const taxed = tax === undefined ? 0 : tax(compensation);
  return {
    grossMonthly: monthlyGross,
    vacationSupplement: 0,
    sickPayDeduction: 0,
    vabDeduction: 0,
    partialParentalDeduction: 0,
    adjustedGross: 0,
    tax: taxed,
    netMonthly: compensation - taxed,
    isFullParentalLeave: true,
    fkSjukCompensation: compensation,
  };
}
