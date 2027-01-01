// The balances that Payday suggests for the accounts that money is spent
// from. Every number here is worked out by hand, next to the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { suggestedBalances } from "../src/calc/plans/index.ts";
import { type Tables, row } from "./made.ts";
import { bookOfTables, id, on } from "./money-made.ts";

const PAYDAY = dayOf("2026-06-25");
const [pay, bills, card, savings] = ["acc-pay-0000001", "acc-bills-00001", "acc-card-000001", "acc-savings-002"];

/** Pay gets 30 000 on the 25th: 10 000 to Bills, 4 000 to Card, and the rest to Savings. Card is emptied on the 27th, and 6 000 of bills leave Bills, of which half of what is left then goes to Savings. */
function tables(balances: [string, string, number][], income = "fixed(30000)"): Tables {
  let n = 0;
  const transfer = (more: Record<string, unknown>) => row.transfer(`transfer-${String(n).padStart(20, "0")}`, { name: `T${n}`, start_date: dayOf("2025-01-01"), created_at: 1767182400 + n++, ...more });
  const share = { amount_type: "percent", amount_fixed: "fixed(0)" };
  return {
    account: [row.account(pay, { name: "Pay" }), row.account(bills, { name: "Bills" }), row.account(card, { name: "Card" }), row.account(savings, { name: "Savings" })],
    account_snapshot: balances.map(([account, date, amount]) => row.snapshot(account, dayOf(date), `fixed(${amount})`)),
    transfer_template: [
      transfer({ to_account_id: pay, amount_fixed: income, recurrence: "*-*-25" }),
      transfer({ from_account_id: pay, to_account_id: bills, amount_fixed: "fixed(10000)", recurrence: "*-*-25", priority: 1 }),
      transfer({ from_account_id: pay, to_account_id: card, amount_fixed: "fixed(4000)", recurrence: "*-*-25", priority: 1 }),
      transfer({ from_account_id: pay, to_account_id: savings, ...share, amount_percent: 1, recurrence: "*-*-25", priority: 2 }),
      transfer({ from_account_id: bills, amount_fixed: "fixed(6000)", recurrence: "*-*-27" }),
      transfer({ from_account_id: card, ...share, amount_percent: 1, recurrence: "*-*-27" }),
      transfer({ from_account_id: bills, to_account_id: savings, ...share, amount_percent: 0.5, recurrence: "*-*-27", priority: 3 }),
      transfer({ from_account_id: savings, amount_fixed: "fixed(500)", recurrence: "2026-07-01", start_date: dayOf("2026-07-01") }),
    ],
  };
}

const suggested = (t: Tables, day = PAYDAY, entered = {}) => Object.fromEntries(suggestedBalances(on(bookOfTables(t), day), day, entered));
const before: [string, string, number][] = [[pay, "2026-05-25", 0], [bills, "2026-05-25", 10000], [card, "2026-05-25", 4000], [savings, "2026-05-25", 50000]];

test("the accounts that are filled from another and spent from get what the plans leave in them", () => {
  // Bills: 10 000 less 6 000, and half of the 4 000 left. 2 000, and 10 000 more on the day. Card was emptied, and gets 4 000.
  assert.deepEqual(suggested(tables(before)), { [id(bills)]: 12000, [id(card)]: 4000 });
  // On a day that fills none of them there is nothing to suggest.
  assert.deepEqual(suggested(tables(before), dayOf("2026-06-27")), {});
});

test("a balance that is recorded on the day itself changes nothing, and one on another day only its own account", () => {
  assert.deepEqual(suggested(tables([...before, [bills, "2026-06-25", 1], [savings, "2026-06-25", 1]])), { [id(bills)]: 12000, [id(card)]: 4000 });
  // Looked at on 10 June, Savings says nothing about Bills. Bills then, with 2 500, has no more bills before the 25th.
  assert.deepEqual(suggested(tables([...before, [savings, "2026-06-10", 1]])), { [id(bills)]: 12000, [id(card)]: 4000 });
  assert.deepEqual(suggested(tables([...before, [bills, "2026-06-10", 2500]])), { [id(bills)]: 12500, [id(card)]: 4000 });
});

test("without a balance, an account gets what comes that day", () => {
  assert.deepEqual(suggested(tables([])), { [id(bills)]: 10000, [id(card)]: 4000 });
});

test("an amount that is typed for the day counts", () => {
  const t = tables(before);
  t["transfer_template"]![1]!["amount_fixed"] = "uniform(9000,11000)";
  const typed = id(t["transfer_template"]![1]!["id"] as string);
  assert.deepEqual(suggested(t), { [id(bills)]: 12000, [id(card)]: 4000 });
  assert.deepEqual(suggested(t, PAYDAY, { [typed]: 9500 }), { [id(bills)]: 11500, [id(card)]: 4000 });
});

test("an account that income comes into, and one that is only saved in, have none", () => {
  const t = tables(before);
  t["transfer_template"]![0]!["to_account_id"] = bills;
  assert.deepEqual(suggested(t), { [id(card)]: 4000 });
});
