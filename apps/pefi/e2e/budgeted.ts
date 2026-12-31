// The budget of a reference case as pefi counts it. pefigo, which the
// reference is recorded from, has every recurring transfer in full. pefi has
// each by its share of a month: what it is charged in twelve months, a
// twelfth of it.
import type { Case } from "./reference.ts";

/**
 * The entries of generated/78 that aren't charged once a month, with how
 * often they are in twelve months: "Buffert 16" on the 7th, 14th, 21st and
 * 28th of every month, the days that 7 divides, and "Ränta 14" every 30 June.
 */
export const TIMES_78: Record<string, number> = { "Buffert 16": 48, "Ränta 14": 1 };

export interface BudgetOf {
  /** By total, the largest first, and so are the items of each. */
  categories: { name: string; total: number; items: { name: string; amount: number }[] }[];
  grandTotal: number;
}

/** pefigo's budget of the case with the entries named counted so many times in twelve months, where pefigo counts each once a month. */
export function budgetOf(c: Case, times: Record<string, number>): BudgetOf {
  const categories: BudgetOf["categories"] = c.expect["budget"].categories.map((category: { name: string; items: { name: string; amount: number }[] }) => {
    const items = category.items.map((item) => ({ name: item.name, amount: (item.amount * (times[item.name] ?? 12)) / 12 })).sort((a, b) => b.amount - a.amount);
    return { name: category.name, total: items.reduce((sum, item) => sum + item.amount, 0), items };
  });
  categories.sort((a, b) => b.total - a.total);
  return { categories, grandTotal: categories.reduce((sum, category) => sum + category.total, 0) };
}
