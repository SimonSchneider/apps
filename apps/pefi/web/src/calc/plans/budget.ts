/**
 * The Budget: a month of the recurring transfers that have a category, and
 * the interest of the accounts that have one, by category (pefigo's
 * budget.go).
 */
import { round } from "../gonum.ts";
import { mean } from "../uncertain.ts";
import { growthAppliedOn, latestBalances } from "./accounts.ts";
import type { Household } from "./household.ts";
import { monthly } from "./schedule.ts";
import { type SourceShown, sourceShown } from "./templates.ts";
import { compareNumber, compareText } from "./text.ts";

/** A number as a chart shows it: to two decimals, a half away from zero. */
export const rounded = (x: number): number => round(x * 100) / 100;

export const NO_COLOR = "#999999";

export interface BudgetItem {
  name: string;
  amount: number;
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
    const add = (categoryId: string, name: string, amount: number, source: BudgetItem["source"], from: BudgetItem["from"]) => {
      let group = groups.get(categoryId);
      if (group === undefined) {
        const category = known.get(categoryId);
        groups.set(categoryId, (group = { categoryId: category?.id ?? "", name: category?.name ?? "", color: category === undefined || category.color === "" ? NO_COLOR : category.color, total: 0, share: 0, chartValue: 0, items: [] }));
      }
      group.items.push({ name, amount, source, chartValue: rounded(amount), from });
      group.total += amount;
    };
    for (const t of monthly(on)) {
      const amount = Math.abs(t.amount);
      if (t.template.categoryId === null || amount === 0) continue;
      add(t.template.categoryId, t.template.name, amount, "transfer", { templateId: t.template.id, made: t.template.source === undefined ? null : sourceShown(t.template.source) });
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
