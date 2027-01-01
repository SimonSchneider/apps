// How long the numbers take on a household of the owner's size. Everything
// but a forecast is worked out again whenever the data changes, on a phone, so
// each has to be quick from nothing: the times here are of a Household that
// has worked out nothing yet, and of all of them on one Household, which
// shares what they have in common.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import * as plans from "../src/calc/plans/index.ts";
import { OWNER_TODAY, ownerBook, ownerGiven, ownerSize } from "./calc-cases-owner.ts";

const book = ownerBook();
const given = ownerGiven();
// A day that Transfer Templates are charged on, for the Transfer Calculator.
const PAYDAY = dayOf("2027-01-25");
const SHARES = book.account.find((a) => a.startup)!.id;

/** Every number a screen shows that isn't a forecast's points. */
const numbers: Record<string, (h: plans.Household) => unknown> = {
  baseline: (h) => plans.baseline(h),
  forecastStart: (h) => plans.forecastStart(h),
  forecastError: (h) => plans.forecastError(h),
  accounts: (h) => plans.accounts(h),
  netWorth: (h) => plans.netWorth(h),
  startupShares: (h) => plans.startupShares(h),
  startupSharesHistory: (h) => plans.startupSharesHistory(h, SHARES),
  transferTemplates: (h) => plans.transferTemplates(h),
  salaries: (h) => plans.salaries(h),
  billAccounts: (h) => plans.billAccounts(h),
  dashboard: (h) => plans.dashboard(h),
  balanceHistory: (h) => plans.balanceHistory(h),
  budget: (h) => plans.budget(h),
  transferCalculator: (h) => plans.transferCalculator(h),
  "transferCalculator, a payday with amounts": (h) => {
    const asked = plans.transferCalculator(h, PAYDAY);
    return plans.transferCalculator(h, PAYDAY, Object.fromEntries(asked.needsAmount.map((t) => [t.id, 1000])));
  },
  "cashflows by account": (h) => plans.cashflows(h, "account"),
  "cashflows by Account Type": (h) => plans.cashflows(h, "accountType"),
  dashboardForecast: (h) => plans.dashboardForecast(h),
  "prepareForecast by Account Type": (h) => plans.prepareForecast(h, { groupBy: "type" }),
  "prepareForecast by account": (h) => plans.prepareForecast(h, { groupBy: "none" }),
};

/** The median time of a piece of work, in milliseconds, after it has run a few times. */
function time(work: () => unknown, runs = 15): number {
  for (let i = 0; i < 5; i++) work();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const from = performance.now();
    work();
    times.push(performance.now() - from);
  }
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)]!;
}

test("the made-up household is of the owner's size", () => {
  assert.deepEqual(ownerSize(book), { accounts: 25, balances: 1713, transfers: 55, salaries: 2, bills: 26, events: 7 });
  const h = plans.household(book, given);
  assert.equal(plans.forecastError(h), null);
  // Nothing fails, and every part has something in it.
  for (const [name, work] of Object.entries(numbers)) assert.notEqual(work(h), undefined, name);
  assert.equal(plans.salaries(h).filter((s) => s.segmentsError === null).length, 2);
  assert.equal(plans.transferTemplates(h).unavailable.length, 0);
  assert.equal(plans.baseline(h).events.length, 5);
  assert.equal(plans.forecastStart(h), "2026-12-04");
  assert.ok(OWNER_TODAY > plans.forecastStart(h)!);
  // The payday has amounts to enter, and the Transfer Calculator moves money once they are.
  const asked = plans.transferCalculator(h, PAYDAY);
  assert.ok(asked.needsAmount.length > 0 && !asked.ready);
  const entered = plans.transferCalculator(h, PAYDAY, Object.fromEntries(asked.needsAmount.map((t) => [t.id, 1000])));
  assert.ok(entered.ready && entered.moves.length > 0);
});

test("every number but a forecast's points is quick on a household of the owner's size", (t) => {
  const lines: string[] = [];
  let slowest = 0;
  for (const [name, work] of Object.entries(numbers)) {
    const ms = time(() => work(plans.household(book, given)));
    slowest = Math.max(slowest, ms);
    lines.push(`${name} ${ms.toFixed(2)}`);
  }
  const all = time(() => {
    const h = plans.household(book, given);
    for (const work of Object.values(numbers)) work(h);
  });
  t.diagnostic(`owner-sized household, ms each from nothing: ${lines.join(", ")}`);
  t.diagnostic(`owner-sized household, all of them on one Household: ${all.toFixed(2)} ms`);
  // The aim is 20 ms each on a phone, which is several times slower than where tests run: alone, the slowest takes
  // about 3 ms here and all of them 11. The bounds are wide, since other tests run at the same time. They catch work
  // that has become of another order, such as a loop over every balance for every account and day.
  assert.ok(slowest < 50, `the slowest takes ${slowest.toFixed(1)} ms`);
  assert.ok(all < 150, `all of them take ${all.toFixed(1)} ms`);
});
