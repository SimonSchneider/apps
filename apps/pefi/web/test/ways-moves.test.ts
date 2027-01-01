// What to move between two accounts on a payday: pefigo says it with its
// fractions, pefi as a whole number (`movesHaveFractions` in calc/ways.ts).
// Every number here is worked out by hand, next to the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { type Move, PEFI, PEFIGO, type Ways, givenOf, household, payday, ratesOf, transferCalculator } from "../src/calc/plans/index.ts";
import { row } from "./made.ts";
import { bookOfTables, id, ids } from "./money-made.ts";

const DAY = dayOf("2026-06-25");
const [checking, savings] = [id(ids.checking), id(ids.savings)];

/** The 25th with a transfer for each amount: from Checking to Savings, or back for one below zero. */
function on(ways: Ways, amounts: number[]) {
  const transfers = amounts.map((amount, i) =>
    row.transfer(`transfer-${i}-0123456789abcdef0123`, {
      name: `Number ${i}`,
      from_account_id: amount > 0 ? ids.checking : ids.savings,
      to_account_id: amount > 0 ? ids.savings : ids.checking,
      amount_fixed: `fixed(${Math.abs(amount)})`,
      recurrence: "*-*-25",
      start_date: dayOf("2025-01-01"),
      created_at: 1767182400 + i,
    }),
  );
  const book = bookOfTables({ account: [row.account(ids.checking, { name: "Checking" }), row.account(ids.savings, { name: "Savings" })], transfer_template: transfers });
  return household(book, givenOf({ today: DAY, tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways }));
}
const moves = (ways: Ways, ...amounts: number[]): Move[] => payday(on(ways, amounts), DAY).moves;
const there = (amount: number): Move[] => [{ from: checking, to: savings, amount }];

test("a move is the nearest whole number, where pefigo's has its fractions", () => {
  assert.deepEqual(moves(PEFIGO, 1500.25), there(1500.25));
  assert.deepEqual(moves(PEFI, 1500.25), there(1500));
  assert.deepEqual(moves(PEFI, 1500.5), there(1501));
  assert.deepEqual(moves(PEFI, 1500.75), there(1501));
  assert.deepEqual(moves(PEFI, 1500), there(1500));
});

test("a move is rounded once, after everything between its two accounts is added up", () => {
  // 10,50 + 10,50 + 10,50 = 31,50 is 32. Each rounded by itself would be 3 × 11 = 33.
  assert.deepEqual(moves(PEFI, 10.5, 10.5, 10.5), there(32));
  // 100,50 there and 50,25 back: 50,25 there.
  assert.deepEqual(moves(PEFIGO, 100.5, -50.25), there(50.25));
  assert.deepEqual(moves(PEFI, 100.5, -50.25), there(50));
  // 50,25 there and 100,75 back: 50,50 back.
  assert.deepEqual(moves(PEFI, 50.25, -100.75), [{ from: savings, to: checking, amount: 51 }]);
});

test("what rounds to nothing isn't a move", () => {
  assert.deepEqual(moves(PEFIGO, 0.25), there(0.25));
  assert.deepEqual(moves(PEFI, 0.25), []);
  assert.deepEqual(moves(PEFI, 100.25, -100), []);
  assert.deepEqual(moves(PEFI, 0.5), there(1));
});

test("only the moves are rounded: the transfers and what they do to each account stay exact", () => {
  const day = payday(on(PEFI, [1500.25]), DAY);
  assert.deepEqual(day.transfers.map((t) => [t.expected, t.amount]), [[1500.25, 1500.25]]);
  assert.deepEqual(day.accounts, [
    { id: checking, in: 0, out: 1500.25 },
    { id: savings, in: 1500.25, out: 0 },
  ]);
});

test("the Transfer Calculator's moves are whole numbers too", () => {
  const book = bookOfTables({
    account: [row.account(ids.checking, { name: "Checking" }), row.account(ids.savings, { name: "Savings" })],
    transfer_template: [row.transfer(ids.topUp, { name: "Top-up", from_account_id: ids.checking, to_account_id: ids.savings, amount_fixed: "uniform(1000,2000)", recurrence: "*-*-25", start_date: dayOf("2025-01-01") })],
  });
  const typed = (ways: Ways) => transferCalculator(household(book, givenOf({ today: DAY, tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways })), DAY, { [id(ids.topUp)]: 1800.75 }).moves;
  assert.deepEqual(typed(PEFIGO), there(1800.75));
  assert.deepEqual(typed(PEFI), there(1801));
});
