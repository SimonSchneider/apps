// The Cashflows' screen: pefigo's recorded nodes and links in every reference
// case, each node in its Account Type's paint, the same flows as a list, and
// where the arrow keys lead in the diagram.
import assert from "node:assert/strict";
import { test } from "node:test";
import { household } from "../src/calc/plans/index.ts";
import { flowsOf } from "../src/screens/money/cashflows/flows.ts";
import { arrangeFlows, neighbour } from "../src/ui/charts/flow.ts";
import { bookOf, cases, givenOf } from "./calc-cases-read.ts";
import { made } from "./money-made.ts";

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
