// Where a forecast starts: pefigo's on the day of the latest balance, which is
// what an account held before the day's transfers, and pefi's the day after,
// as its balances are recorded after them (`balanceBeforeTransfers` in
// calc/ways.ts). Every number here is worked out by hand, next to the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { PEFI, PEFIGO, type Ways, forecastStart, givenOf, household, payday, prepareForecast, ratesOf, runOf, startSkipped, transferCalculator } from "../src/calc/plans/index.ts";
import { type Tables, row } from "./made.ts";
import { bookOfTables, id, ids } from "./money-made.ts";

const PAYDAY = dayOf("2026-06-25");

/** Checking with 20 000 on 1 June and 10 000 on the 25th, of which 1 000 and then a tenth go to Savings on every 25th. Savings has 0 and then 5 000. */
function tables(more: Tables = {}): Tables {
  const saves = { from_account_id: ids.checking, to_account_id: ids.savings, recurrence: "*-*-25", start_date: dayOf("2025-01-01") };
  return {
    account: [row.account(ids.checking, { name: "Checking" }), row.account(ids.savings, { name: "Savings" })],
    account_snapshot: [
      row.snapshot(ids.checking, dayOf("2026-06-01"), "fixed(20000)"),
      row.snapshot(ids.savings, dayOf("2026-06-01"), "fixed(0)"),
      row.snapshot(ids.checking, PAYDAY, "fixed(10000)"),
      row.snapshot(ids.savings, PAYDAY, "fixed(5000)"),
    ],
    transfer_template: [
      row.transfer(ids.topUp, { name: "Top-up", ...saves, amount_fixed: "fixed(1000)", created_at: 1767182400 }),
      row.transfer(ids.saving, { name: "Saving", ...saves, amount_type: "percent", amount_fixed: "fixed(0)", amount_percent: 0.1, priority: 1, created_at: 1767182401 }),
    ],
    ...more,
  };
}

function on(ways: Ways, more?: Tables) {
  const book = bookOfTables(tables(more));
  return household(book, givenOf({ today: PAYDAY, tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways }));
}

/** What Checking holds on each day that the forecast reports. */
function checking(ways: Ways, interval: string, more?: Tables): Record<string, number> {
  const prepared = prepareForecast(on(ways, more), { through: "2026-07-26", interval, groupBy: "none", quantiles: [], samples: 2 });
  const run = runOf(prepared);
  while (!run.done) run.step();
  const result = run.result();
  const mean = result.series.find((s) => s.id === id(ids.checking))!.mean;
  return Object.fromEntries(result.days.map((day, i) => [dateOf(day), Math.round(mean[i]! * 100) / 100]));
}

test("a forecast starts the day after the latest balance, without the transfers of its day", () => {
  assert.equal(forecastStart(on(PEFIGO)), "2026-06-25");
  assert.equal(forecastStart(on(PEFI)), "2026-06-26");
  // pefigo takes 1 000 and a tenth of the 9 000 left from the 10 000 that day: 8 100. And again in July: 7 100 less 710 is 6 390.
  assert.deepEqual(checking(PEFIGO, "*-*-26"), { "2026-06-26": 8100, "2026-07-26": 6390 });
  // pefi's 10 000 are what was left. In July: 9 000 less 900 is 8 100.
  assert.deepEqual(checking(PEFI, "*-*-26"), { "2026-06-26": 10000, "2026-07-26": 8100 });
});

test("a day's transfers are of what the accounts held before it, also once its balances are recorded", () => {
  // pefigo: 1 000, and a tenth of 9 000. pefi: 1 000, and a tenth of 20 000 less 1 000.
  const amounts = (ways: Ways) => payday(on(ways), PAYDAY).transfers.map((t) => t.amount);
  assert.deepEqual(amounts(PEFIGO), [1000, 900]);
  assert.deepEqual(amounts(PEFI), [1000, 1900]);
  const typed = [row.transfer(ids.gift, { name: "Gift", from_account_id: ids.checking, to_account_id: ids.savings, amount_fixed: "uniform(1,3)", recurrence: "*-*-25", start_date: 0 })];
  const both = { transfer_template: [...tables()["transfer_template"]!, ...typed] };
  // With 100 typed for the gift: a tenth of 8 900, and of 18 900.
  const moved = (ways: Ways) => transferCalculator(on(ways, both), PAYDAY, { [id(ids.gift)]: 100 }).moves.map((m) => m.amount);
  assert.deepEqual([moved(PEFIGO), moved(PEFI)], [[1990], [2990]]);
});

test("Forecast Start Days are looked for from the day after", () => {
  const start = (ways: Ways, days: string) => forecastStart(on(ways, { app_setting: [row.setting("forecast_start_days", days)] }));
  assert.deepEqual([start(PEFIGO, "*-*-25"), start(PEFI, "*-*-25")], ["2026-06-25", "2026-07-25"]);
  assert.deepEqual([start(PEFIGO, "*-*-01"), start(PEFI, "*-*-01")], ["2026-07-01", "2026-07-01"]);
  assert.equal(startSkipped(on(PEFI, { app_setting: [row.setting("forecast_start_days", "*-*-25")] }), PAYDAY), "2026-07-25");
});

test("what shares are bought for is taken from the day after the latest balance", () => {
  const acme = "acc-startup-004";
  const bought = (date: string): Tables => ({
    account: [...tables()["account"]!, row.account(acme, { name: "Acme" })],
    startup_share_account: [row.startup(acme)],
    investment_round: [row.round("round-one-0123456789abcdef012345", acme, { date: dayOf("2025-01-01") })],
    share_change: [row.shareChange("change-one-0123456789abcdef01234", acme, { date: dayOf(date), total_price: 600, cash_account_id: ids.checking })],
  });
  // 10 000 on the 25th, which has what was paid until then. The day after, 600 less.
  assert.equal(checking(PEFI, "*-*-27", bought("2026-06-25"))["2026-06-27"], 10000);
  assert.equal(checking(PEFI, "*-*-27", bought("2026-06-26"))["2026-06-27"], 9400);
});
