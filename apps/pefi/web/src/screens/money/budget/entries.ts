// The Budget as its screen shows it: pefigo's categories and their entries
// (`budget` of calc/plans), each entry with what it is and where it is edited.
// The numbers are the calculation's, and so is what each entry is made from.
import { type Household, budget } from "../../../calc/plans/index.ts";
import { type Paint, paint } from "../../../ui/charts/colors.ts";
import { inSentence, paintOf, recurrenceSaid, UNCATEGORIZED } from "../../../ui/fields/plain.ts";
import { moneyPlace, sourceHref } from "../links.ts";

/** What an entry of the budget is. */
export type EntryKind = "Transfer" | "Salary" | "Bill" | "Interest";

/** Why an entry isn't what it is charged: it isn't charged once a month. */
export interface Shared {
  /** What one charge is. */
  charge: number;
  /** When it is charged, for the middle of a sentence: "every 3rd month on the 1st". */
  when: string;
  /** How often that is in the twelve months that start with this one: "4 times". */
  times: string;
}

export interface Entry {
  name: string;
  /** What it comes to in a month. */
  amount: number;
  /** How that comes about, for an entry that isn't charged once a month: a twelfth of its charges in twelve months. */
  shared: Shared | undefined;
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

/** How often something is charged: "once", "twice", "7 times", and "never" for what isn't. */
export function timesSaid(times: number): string {
  return times === 0 ? "never" : times === 1 ? "once" : times === 2 ? "twice" : `${times} times`;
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
          if ("accountId" in item.from) return { name: item.name, amount: item.amount, shared: undefined, kind: "Interest", href: moneyPlace.account(item.from.accountId) };
          const { templateId, made } = item.from;
          const kind: EntryKind = made?.type === "salary" ? "Salary" : made?.type === "bill" ? "Bill" : "Transfer";
          const shared = item.share === null ? undefined : { charge: item.share.charge, when: inSentence(recurrenceSaid(item.share.recurrence)), times: timesSaid(item.share.times) };
          return { name: item.name, amount: item.amount, shared, kind, href: made ? sourceHref(made) : moneyPlace.transfer(templateId) };
        }),
      };
    }),
  };
}
