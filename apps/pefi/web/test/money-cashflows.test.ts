// The Cashflows' screen: pefigo's recorded nodes and links in every reference
// case, each node in its Account Type's paint, the same flows as a list, which
// transfers are left out, and where the arrow keys lead in the diagram.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { PEFIGO, cashflows, givenOf as answered, household, ratesOf } from "../src/calc/plans/index.ts";
import type { Book } from "../src/model/book.ts";
import { flowsOf } from "../src/screens/money/cashflows/flows.ts";
import { arrangeFlows, neighbour } from "../src/ui/charts/flow.ts";
import { bookOf, cases, givenOf } from "./calc-cases-read.ts";
import { row } from "./made.ts";
import { TODAY, bookOfTables, id, made, on } from "./money-made.ts";

/** What a Household is made of here: none of this needs Skatteverket's tables. */
const plainGiven = (book: Book) => answered({ today: dayOf(TODAY), tax: { rates: {}, tables: {} }, rates: ratesOf(book) });

/* eslint-disable @typescript-eslint/no-explicit-any */

test("the diagram and the list have pefigo's nodes and links in every reference case, by account and by account type", (t) => {
  let [count, nodes, links, failing] = [0, 0, 0, 0];
  for (const c of cases()) {
    const book = bookOf(c);
    const h = household(book, givenOf(c, book));
    for (const [by, name] of [["account", "by_account"], ["accountType", "by_account_type"]] as const) {
      const want = c.expect["cashflows"][name];
      if (want === undefined || want.error !== undefined || c.expect["cashflows"].error !== undefined) {
        assert.throws(() => flowsOf(h, by), c.name);
        failing++;
        continue;
      }
      const mine = flowsOf(h, by);
      assert.deepEqual(mine.nodes.map((n) => [n.id, n.color]), want.nodes.map((n: any) => [n.name, n.color]), c.name);
      assert.deepEqual(mine.flows, want.links.map((l: any) => ({ from: l.source, to: l.target, amount: l.value, label: l.label })), c.name);
      // Every node has a paint, and the list has every link once.
      assert.ok(mine.nodes.every((n) => n.paint !== undefined), c.name);
      const listed = mine.list.flatMap((from) => from.to.map((to) => to.amount)).sort((a, b) => a - b);
      assert.deepEqual(listed, want.links.map((l: any) => l.value).sort((a: number, b: number) => a - b), c.name);
      for (const from of mine.list) assert.ok(Math.abs(from.total - from.to.reduce((sum, to) => sum + to.amount, 0)) < 1e-6, c.name);
      count++;
      nodes += mine.nodes.length;
      links += mine.flows.length;
    }
  }
  t.diagnostic(`${count} diagrams, ${nodes} nodes, ${links} links, and ${failing} where pefigo's page fails too`);
  assert.ok(count > 800 && links > 500);
});

test("a node has the color of its Account Type, and Income and Expenses keep pefigo's", () => {
  const byAccount = flowsOf(made(), "account");
  assert.deepEqual(
    byAccount.nodes.map((n) => [n.name, n.paint?.color]),
    [
      ["Checking", "#2a78d6"],
      ["Savings", "#1baf7a"],
      ["Income", "#388E3C"],
      ["Expenses", "#D32F2F"],
    ],
  );
  const byType = flowsOf(made(), "accountType");
  assert.deepEqual(
    byType.nodes.map((n) => [n.name, n.paint?.color]),
    [
      ["Everyday", "#2a78d6"],
      ["Savings", "#1baf7a"],
      ["Income", "#388E3C"],
      ["Expenses", "#D32F2F"],
    ],
  );
});

test("the list has what leaves each node: Income first, then the largest, each with its largest first", () => {
  const { list } = flowsOf(made(), "account");
  assert.deepEqual(
    list.map((from) => [from.from, from.total, from.to.map((to) => [to.name, to.amount, to.transfers])]),
    [
      ["Income", 72000, [["Checking", 72000, "Acme, Pay"]]],
      [
        "Checking",
        list[1]!.total,
        [
          ["Expenses", 10229, "Rent, Streaming, Power, Water"],
          ["Savings", list[1]!.to[1]!.amount, "Top-up, Saving"],
        ],
      ],
    ],
  );
  assert.equal(list[1]!.total, 10229 + list[1]!.to[1]!.amount);
});

/** Pay and rent on a checking account, and a meal card that an employer fills and lunches empty. */
function mealCard(): Book {
  const [checking, card] = ["acc-checking-01", "acc-mealcard-02"];
  const monthly = (name: string, more: Record<string, unknown>) => row.transfer(`transfer-${name}`, { recurrence: "*-*-25", start_date: dayOf("2025-01-01"), ...more });
  return bookOfTables({
    account: [row.account(checking, { name: "Checking" }), row.account(card, { name: "Card" })],
    transfer_template: [
      monthly("pay-000001", { name: "Pay", to_account_id: checking, amount_fixed: "fixed(30000)" }),
      monthly("rent-00001", { name: "Rent", from_account_id: checking, amount_fixed: "fixed(9000)" }),
      monthly("card-00001", { name: "Matkort", to_account_id: card, amount_fixed: "fixed(2000)" }),
      monthly("lunch-0001", { name: "Lunches", from_account_id: card, amount_fixed: "fixed(1800)" }),
      monthly("extra-0001", { name: "Extra to Matkort", from_account_id: checking, to_account_id: card, amount_fixed: "fixed(500)" }),
      // Neither of these moves anything today, so neither would be in the diagram anyway.
      monthly("old-000001", { name: "Matkort, the old one", to_account_id: card, amount_fixed: "fixed(900)", enabled: false }),
      monthly("once-00001", { name: "Matkort, a gift", to_account_id: card, amount_fixed: "fixed(300)", recurrence: "2026-09-01" }),
    ],
    // pefigo looks at the name of everything in the schedule, a Salary too.
    salary: [row.salary("salary-benefit1", { name: "Matkort benefit", to_account_id: card })],
    salary_amount: [row.salaryAmount("amount-benefit1", "salary-benefit1", { amount: "fixed(1000)", start_date: dayOf("2025-01-01") })],
  });
}

const links = (c: { links: { source: string; target: string; value: number; label: string }[] }) => c.links.map((l) => [l.source, l.target, l.value, l.label]);

test("Cashflows leaves out the transfers that say so themselves, and the name means nothing", () => {
  const imported = mealCard();
  // The import turned the switch on for the four with Matkort in their name. Here, one of them is turned off again, and Lunches is turned on.
  assert.deepEqual(imported.transfer.filter((t) => t.noCashflow).map((t) => t.name).sort(), ["Extra to Matkort", "Matkort", "Matkort, a gift", "Matkort, the old one"]);
  const book: Book = { ...imported, transfer: imported.transfer.map((t) => (t.name === "Extra to Matkort" ? { ...t, noCashflow: false } : t.name === "Lunches" ? { ...t, noCashflow: true } : t)) };
  const mine = cashflows(on(book, dayOf(TODAY)), "account");
  // What is left: the pay, the rent, the 500 that say they count, and the Salary, which has no switch.
  assert.deepEqual(links(mine), [
    ["Checking", "Card", 500, "Extra to Matkort"],
    ["Checking", "Expenses", 9000, "Rent"],
    ["Income", "Card", 1000, "Matkort benefit"],
    ["Income", "Checking", 30000, "Pay"],
  ]);
  // The two that are left out and would be in it, in the schedule's order: by name here. Not the disabled one, nor the one that is charged once.
  assert.deepEqual(mine.leftOut.map((t) => t.name), ["Lunches", "Matkort"]);
  assert.deepEqual(mine.leftOut.map((t) => t.id), [id("transfer-lunch-0001"), id("transfer-card-00001")]);
  // The screen has them too, and the list adds up without them: 500 + 9 000 leave Checking.
  const shown = flowsOf(on(book, dayOf(TODAY)), "account");
  assert.deepEqual(shown.leftOut, mine.leftOut);
  assert.deepEqual(shown.list.map((from) => [from.from, from.total]), [["Income", 31000], ["Checking", 9500]]);

  // Without any switch on, everything is in it: 2 000 + 1 000 reach the Card from outside, and 1 800 leave it.
  const none: Book = { ...book, transfer: book.transfer.map((t) => ({ ...t, noCashflow: false })) };
  const all = cashflows(on(none, dayOf(TODAY)), "account");
  assert.deepEqual(links(all), [
    ["Card", "Expenses", 1800, "Lunches"],
    ["Checking", "Card", 500, "Extra to Matkort"],
    ["Checking", "Expenses", 9000, "Rent"],
    ["Income", "Card", 3000, "Matkort, Matkort benefit"],
    ["Income", "Checking", 30000, "Pay"],
  ]);
  assert.deepEqual(all.leftOut, []);
});

test("counted as pefigo did, Cashflows leaves out what has Matkort in its name, and the switch means nothing", () => {
  const imported = mealCard();
  const book: Book = { ...imported, transfer: imported.transfer.map((t) => (t.name === "Extra to Matkort" ? { ...t, noCashflow: false } : t.name === "Lunches" ? { ...t, noCashflow: true } : t)) };
  const h = household(book, { ...plainGiven(book), ways: PEFIGO });
  const theirs = cashflows(h, "account");
  // Matkort, Extra to Matkort and the Salary are out for their names. Lunches is in, whatever it says.
  assert.deepEqual(links(theirs), [
    ["Card", "Expenses", 1800, "Lunches"],
    ["Checking", "Expenses", 9000, "Rent"],
    ["Income", "Checking", 30000, "Pay"],
  ]);
  assert.deepEqual(theirs.leftOut, []);
});

test("the arrow keys go along a column, and to the nearest node of the next one", () => {
  const { nodes, flows } = flowsOf(made(), "account");
  const arranged = arrangeFlows(nodes, flows);
  const at = (id: string) => arranged.nodes.find((n) => n.id === id)!;
  assert.deepEqual([at("Income").layer, at("Checking").layer, at("Savings").layer, at("Expenses").layer], [0, 1, 2, 2]);
  assert.equal(neighbour(arranged.nodes, at("Income"), "ArrowRight")?.id, "Checking");
  assert.equal(neighbour(arranged.nodes, at("Checking"), "ArrowLeft")?.id, "Income");
  assert.equal(neighbour(arranged.nodes, at("Income"), "ArrowLeft"), undefined);
  assert.equal(neighbour(arranged.nodes, at("Income"), "ArrowDown"), undefined);
  const [upper, lower] = [at("Savings"), at("Expenses")].sort((a, b) => a.top - b.top) as [(typeof arranged.nodes)[number], (typeof arranged.nodes)[number]];
  assert.equal(neighbour(arranged.nodes, upper, "ArrowDown"), lower);
  assert.equal(neighbour(arranged.nodes, lower, "ArrowUp"), upper);
  assert.equal(neighbour(arranged.nodes, upper, "ArrowUp"), undefined);
  assert.equal(neighbour(arranged.nodes, upper, "ArrowLeft")?.id, "Checking");
  assert.equal(neighbour(arranged.nodes, at("Checking"), "ArrowRight")?.layer, 2);
  // Any other key leads nowhere.
  assert.equal(neighbour(arranged.nodes, at("Checking"), "Enter"), undefined);
});
