// The Budget's screen: pefigo's recorded categories, totals and entries in
// every reference case, and where each entry leads.
import assert from "node:assert/strict";
import { test } from "node:test";
import { budget, household } from "../src/calc/plans/index.ts";
import { budgeted } from "../src/screens/money/budget/entries.ts";
import { UNCATEGORIZED } from "../src/ui/fields/plain.ts";
import { bookOf, cases, givenOf, pefiId } from "./calc-cases-read.ts";
import { bookOfTables, id, ids, made, on, tables, TODAY } from "./money-made.ts";
import { dayOf } from "../src/calc/day.ts";
import { row } from "./made.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

test("the Budget has pefigo's categories, totals and entries in every reference case, and adds nothing", (t) => {
  let [count, categories, entries, linked, failing] = [0, 0, 0, 0, 0];
  for (const c of cases()) {
    const book = bookOf(c);
    const h = household(book, givenOf(c, book));
    const want = c.expect["budget"];
    if (want.error !== undefined) {
      assert.throws(() => budgeted(h), c.name);
      failing++;
      continue;
    }
    const mine = budgeted(h);
    assert.equal(mine.grandTotal, want.grand_total, c.name);
    assert.deepEqual(
      mine.categories.map((category) => ({ id: category.id.startsWith("gone-") ? "" : category.id, total: category.total, items: category.entries.map((e) => [e.name, e.amount, e.kind === "Interest" ? "interest" : "transfer"]) })),
      want.categories.map((category: any) => ({ id: category.category_id === "" ? "" : pefiId(category.category_id), total: category.total, items: category.items.map((i: any) => [i.name, i.amount, i.source]) })),
      c.name,
    );
    for (const category of mine.categories) {
      // The largest first, as pefigo has them.
      assert.deepEqual(category.entries.map((e) => e.amount), category.entries.map((e) => e.amount).sort((a, b) => b - a), c.name);
      for (const entry of category.entries) {
        entries++;
        if (entry.href !== undefined) linked++;
        // An entry that isn't interest is a template of the list, so there is somewhere to edit it.
        if (entry.kind !== "Interest") assert.ok(entry.href, `${c.name}: ${entry.name} leads nowhere`);
      }
    }
    assert.ok(Math.abs(mine.categories.reduce((sum, category) => sum + category.share, 0) - (mine.grandTotal > 0 ? 1 : 0)) < 1e-9, c.name);
    count++;
    categories += mine.categories.length;
  }
  t.diagnostic(`${count} cases, ${categories} categories, ${entries} entries of which ${linked} lead somewhere, and ${failing} cases where pefigo's page fails too`);
  assert.ok(count > 400 && entries > 150);
});

test("an entry says what it is and leads to where it is edited", () => {
  const mine = budgeted(made());
  assert.equal(mine.grandTotal, 10229);
  assert.deepEqual(
    mine.categories.map((category) => [category.name, category.total, category.paint.color, category.entries.map((e) => [e.name, e.amount, e.kind, e.href])]),
    [
      [
        "Housing",
        10100,
        "#eda100",
        [
          ["Rent", 9000, "Transfer", `/money/transfers/${id(ids.rent)}`],
          ["Power", 800, "Bill", `/money/bills/item/${id(ids.power)}`],
          ["Water", 300, "Bill", `/money/bills/item/${id(ids.water)}`],
        ],
      ],
      // Of the two that are alike, the one that is charged today.
      ["Fun", 129, "#8250df", [["Streaming", 129, "Transfer", `/money/transfers/${id(ids.tv)}`]]],
    ],
  );
  assert.equal(mine.categories[0]!.share, 10100 / 10229);
});

test("a Salary's pay and an account's interest are entries too", () => {
  const made = tables();
  made["salary"]![0]!["budget_category_id"] = ids.fun;
  made["account"]![1]!["budget_category_id"] = ids.housing;
  made["growth_model"] = [row.growth("growth-savings-0123456789abcdef0", ids.savings, { annual_growth_rate: "fixed(0.03)", start_date: dayOf("2025-01-01") })];
  const h = on(bookOfTables(made), dayOf(TODAY));
  const mine = budgeted(h);
  const entries = mine.categories.flatMap((category) => category.entries.map((e) => [category.name, e.name, e.kind, e.href]));
  assert.ok(entries.some((e) => e.join() === ["Fun", "Acme", "Salary", `/money/salaries/${id(ids.acme)}`].join()), JSON.stringify(entries));
  assert.ok(entries.some((e) => e.join() === ["Housing", "Savings (interest)", "Interest", `/balances/accounts/${id(ids.savings)}`].join()), JSON.stringify(entries));
  // The numbers are the calculation's.
  assert.equal(mine.grandTotal, budget(h).grandTotal);
});

test("what is in a category that is gone is shown as uncategorized, in pefigo's grey", () => {
  const made = tables();
  made["transfer_template_category"] = made["transfer_template_category"]!.filter((c) => c["id"] !== ids.fun);
  const h = on(bookOfTables(made), dayOf(TODAY));
  const want = budget(h);
  const mine = budgeted(h);
  assert.equal(mine.grandTotal, want.grandTotal);
  assert.deepEqual(want.categories.map((category) => category.categoryId), [id(ids.housing), ""]);
  const gone = mine.categories[1]!;
  assert.deepEqual([gone.id, gone.name, gone.paint.color, gone.total], ["gone-1", UNCATEGORIZED, "#999999", 129]);
  assert.deepEqual(gone.entries.map((e) => [e.name, e.href]), [["Streaming", `/money/transfers/${id(ids.tv)}`]]);
});
