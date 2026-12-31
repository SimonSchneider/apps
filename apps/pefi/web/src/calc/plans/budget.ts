/**
 * The Budget: a month of the recurring transfers that have a category, and
 * the interest of the accounts that have one, by category (pefigo's
 * budget.go).
 *
 * pefigo counts every recurring transfer in full, also one that is charged
 * once a year. Here a transfer counts by its share of a month: what it is
 * charged in a year, a twelfth of it.
 */
import { round } from "../gonum.ts";
import { mean } from "../uncertain.ts";
import { waysOf } from "../ways.ts";
import { growthAppliedOn, latestBalances } from "./accounts.ts";
import { chargesInYear } from "./charges.ts";
import type { Household } from "./household.ts";
import { monthly } from "./schedule.ts";
import { type SourceShown, sourceShown } from "./templates.ts";
import { compareNumber, compareText } from "./text.ts";

/** A number as a chart shows it: to two decimals, a half away from zero. */
export const rounded = (x: number): number => round(x * 100) / 100;

export const NO_COLOR = "#999999";

/** The months that a share of a month is counted over. */
const MONTHS = 12;

/** Why a transfer isn't counted as one charge a month: what one charge is, and how many there are in the twelve months that start with this one. */
export interface Share {
  /** What it moves each time it is charged. */
  charge: number;
  /** The days its recurrence matches in the twelve months. */
  times: number;
  recurrence: string;
}

export interface BudgetItem {
  name: string;
  /** What it comes to in a month. For a transfer that isn't charged twelve times in twelve months: a twelfth of what it is charged in them. */
  amount: number;
  /** How a transfer's amount comes about when it isn't one charge. null where it is, and for interest. */
  share: Share | null;
  /** "transfer", or "interest" for what an account's balance grows by in a month. */
  source: "transfer" | "interest";
  chartValue: number;
  /** What it is made from, which pefigo's budget doesn't say: the Transfer Template of a transfer, with the Salary or the Bill that one is made from, or the account of an interest. */
  from: { templateId: string; made: SourceShown | null } | { accountId: string };
}

export interface BudgetCategory {
  /** "" for a category that isn't there anymore. */
  categoryId: string;
  name: string;
  color: string;
  total: number;
  /** Its part of the grand total, 0 to 1. */
  share: number;
  chartValue: number;
  /** By amount, the largest first. */
  items: BudgetItem[];
}

export interface Budget {
  /** By total, the largest first. */
  categories: BudgetCategory[];
  grandTotal: number;
}

/** The Budget as of today. It throws when the Baseline's Transfer Schedule can't be worked out. */
export function budget(h: Household): Budget {
  return h.once("budget", () => {
    const today = h.today;
    let on;
    try {
      on = h.scheduleToday();
    } catch (err) {
      throw new Error(`loading transfer schedule: ${(err as Error).message}`);
    }
    const known = new Map(h.stored.categories.map((c) => [c.id, c]));
    const groups = new Map<string, BudgetCategory>();
    const add = (categoryId: string, name: string, amount: number, source: BudgetItem["source"], from: BudgetItem["from"], share: Share | null = null) => {
      let group = groups.get(categoryId);
      if (group === undefined) {
        const category = known.get(categoryId);
        groups.set(categoryId, (group = { categoryId: category?.id ?? "", name: category?.name ?? "", color: category === undefined || category.color === "" ? NO_COLOR : category.color, total: 0, share: 0, chartValue: 0, items: [] }));
      }
      group.items.push({ name, amount, share, source, chartValue: rounded(amount), from });
      group.total += amount;
    };
    const everyCharge = waysOf(h.given).budgetCountsEveryCharge;
    const charges = new Map<string, number | undefined>();
    for (const t of monthly(on)) {
      const charge = Math.abs(t.amount);
      const { recurrence } = t.template;
      if (!everyCharge && !charges.has(recurrence)) charges.set(recurrence, chargesInYear(recurrence, today));
      // A recurrence that isn't a date pattern counts as one charge a month, as in pefigo: the forecast says what is wrong with it.
      const times = charges.get(recurrence) ?? MONTHS;
      const share = times === MONTHS ? null : { charge, times, recurrence };
      const amount = share === null ? charge : (charge * times) / MONTHS;
      if (t.template.categoryId === null || amount === 0) continue;
      add(t.template.categoryId, t.template.name, amount, "transfer", { templateId: t.template.id, made: t.template.source === undefined ? null : sourceShown(t.template.source) }, share);
    }
    const baseline = h.baseline();
    if (baseline.accounts.some((a) => a.categoryId !== null)) {
      // A Startup Share account without a recorded balance counts as empty here.
      const latest = latestBalances(h);
      const growth = growthAppliedOn(baseline, today);
      for (const account of baseline.accounts) {
        const applied = growth.get(account.id);
        if (account.categoryId === null || applied === undefined) continue;
        const interest = Math.abs(((latest.get(account.id)?.balance ?? 0) * mean(applied.rate)) / 12.0);
        if (interest !== 0) add(account.categoryId, `${account.name} (interest)`, interest, "interest", { accountId: account.id });
      }
    }
    // pefigo leaves the order of equal totals and amounts to chance. Here equal categories are by ID, and equal items by name and source.
    const categories = [...groups.values()].sort((a, b) => compareNumber(b.total, a.total) || compareText(a.categoryId, b.categoryId));
    let grandTotal = 0;
    for (const category of categories) {
      category.items.sort((a, b) => compareNumber(b.amount, a.amount) || compareText(a.name, b.name) || compareText(a.source, b.source));
      category.chartValue = rounded(category.total);
      grandTotal += category.total;
    }
    for (const category of categories) category.share = grandTotal > 0 ? category.total / grandTotal : 0;
    return { categories, grandTotal };
  });
}
