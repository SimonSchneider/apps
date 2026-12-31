// The Budget as its screen shows it: pefigo's categories and their entries
// (`budget` of calc/plans), each entry with what it is and where it is edited.
// The numbers are the calculation's, and so is what each entry is made from.
import { type Household, budget } from "../../../calc/plans/index.ts";
import { type Paint, paint } from "../../../ui/charts/colors.ts";
import { paintOf, UNCATEGORIZED } from "../../../ui/fields/plain.ts";
import { moneyPlace, sourceHref } from "../links.ts";

/** What an entry of the budget is. */
export type EntryKind = "Transfer" | "Salary" | "Bill" | "Interest";

export interface Entry {
  name: string;
  amount: number;
  kind: EntryKind;
  /** Where it is edited. Nothing for what is made from something that isn't there. */
  href: string | undefined;
}

export interface Category {
  /** The category's id. One that isn't there anymore has "gone" and its place among the categories. */
  id: string;
  name: string;
  paint: Paint;
  total: number;
  /** Its part of the grand total, 0 to 1. */
  share: number;
  /** By amount, the largest first. */
  entries: Entry[];
}

export interface Budgeted {
  /** By total, the largest first. */
  categories: Category[];
  grandTotal: number;
}

/** The Budget as of today. It throws when `budget` does. */
export function budgeted(h: Household): Budgeted {
  const { categories, grandTotal } = budget(h);
  const stored = new Map(h.book.category.map((c) => [c.id, c]));
  return {
    grandTotal,
    categories: categories.map((category, index) => {
      const row = stored.get(category.categoryId);
      return {
        id: row ? row.id : `gone-${index}`,
        // pefigo shows a category that is gone without a name.
        name: row ? category.name || "No name" : UNCATEGORIZED,
        // And in its grey.
        paint: row ? paintOf(h.book.category, row) : paint(index, category.color),
        total: category.total,
        share: category.share,
        entries: category.items.map((item): Entry => {
          if ("accountId" in item.from) return { name: item.name, amount: item.amount, kind: "Interest", href: moneyPlace.account(item.from.accountId) };
          const { templateId, made } = item.from;
          const kind: EntryKind = made?.type === "salary" ? "Salary" : made?.type === "bill" ? "Bill" : "Transfer";
          return { name: item.name, amount: item.amount, kind, href: made ? sourceHref(made) : moneyPlace.transfer(templateId) };
        }),
      };
    }),
  };
}
