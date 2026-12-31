// A transfer into an account above its upper limit: pefigo has it flow back,
// pefi moves nothing (`overLimitFlowsBack` in calc/ways.ts). Every number here
// is worked out by hand, next to the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { PEFI, PEFIGO, type Ways, givenOf, household, payday, prepareForecast, ratesOf, runOf, transferCalculator } from "../src/calc/plans/index.ts";
import * as u from "../src/calc/uncertain.ts";
import { type TestAccount, WAYS, near, newAccount, newTransfer, run, runInput, withBalance, withFixed, withPercent } from "./calc-engine-helpers.ts";
import { bookOfTables, id } from "./money-made.ts";
import { row } from "./made.ts";

const withLimit = (limit: number) => (account: TestAccount) => {
  account.upperLimit = u.fixed(limit);
};

/** One day, 2 January 2027, on which `amount` goes from an account with 1,000 to one with `held` and an upper limit of 300. What the two hold afterwards. */
function moved(ways: Ways, held: number, amount: number, way = WAYS[0]!): [number, number] {
  const from = newAccount("from", withBalance("2027-01-01", u.fixed(1000)));
  const to = newAccount("to", withBalance("2027-01-01", u.fixed(held)), withLimit(300));
  const transfer = newTransfer(from.id, to.id, 1, "2027-01-02", withFixed(u.fixed(amount)));
  const { end } = run(way, 4, "2027-01-02", "2027-01-03", "*-*-*", [from, to], [transfer], 1, ways);
  return [u.mean(end[0]!), u.mean(end[1]!)];
}

const same = (got: [number, number], want: [number, number], what: string) => assert.ok(near(got[0], want[0]) && near(got[1], want[1]), `${what}: got ${got}, want ${want}`);

test("into an account above its upper limit pefi moves nothing, where pefigo takes back what is over", () => {
  for (const way of WAYS) {
    // 500 is 200 over the limit of 300. pefigo: min(300 − 500, 200) = −200, so 1,000 + 200 and 500 − 200.
    same(moved(PEFIGO, 500, 200, way), [1200, 300], `pefigo, ${way.name}`);
    // pefi: nothing is missing up to the limit, so min(0, 200) = 0, and both keep what they had.
    same(moved(PEFI, 500, 200, way), [1000, 500], `pefi, ${way.name}`);
  }
});

test("at and below the limit both count alike: no more than what is missing up to it", () => {
  for (const ways of [PEFI, PEFIGO]) {
    // 250 is 50 short of 300: min(50, 200) = 50 moves. 1,000 − 50 and 250 + 50.
    same(moved(ways, 250, 200), [950, 300], "below, more than fits");
    // 40 fits: 1,000 − 40 and 250 + 40.
    same(moved(ways, 250, 40), [960, 290], "below, all of it fits");
    // Exactly at the limit nothing is missing: min(0, 200) = 0.
    same(moved(ways, 300, 200), [1000, 300], "at the limit");
  }
});

test("an engine that isn't told how to count counts as pefi does", () => {
  const from = newAccount("from", withBalance("2027-01-01", u.fixed(1000)));
  const to = newAccount("to", withBalance("2027-01-01", u.fixed(500)), withLimit(300));
  const transfer = newTransfer(from.id, to.id, 1, "2027-01-02", withFixed(u.fixed(200)));
  // The input as it is, without `ways`: nothing moves, as above.
  const { end } = runInput(WAYS[0]!, 4, { start: dayOf("2027-01-02"), end: dayOf("2027-01-03"), interval: "*-*-*", accounts: [from, to], transfers: [transfer] });
  same([u.mean(end[0]!), u.mean(end[1]!)], [1000, 500], "without ways");
  assert.equal(PEFI.overLimitFlowsBack, false);
  assert.equal(PEFIGO.overLimitFlowsBack, true);
});

test("a transfer that takes money stays what it is: the limit only caps what goes in", () => {
  // 10 % of an account that is 400 overdrawn is −40: it takes 40 from the account it goes to.
  const amounts = (ways: Ways): [number, number] => {
    const from = newAccount("overdrawn", withBalance("2027-01-01", u.fixed(-400)));
    const to = newAccount("to", withBalance("2027-01-01", u.fixed(500)), withLimit(300));
    const { end } = run(WAYS[0]!, 4, "2027-01-02", "2027-01-03", "*-*-*", [from, to], [newTransfer(from.id, to.id, 1, "2027-01-02", withPercent(0.1))], 1, ways);
    return [u.mean(end[0]!), u.mean(end[1]!)];
  };
  // pefi: min(0, −40) = −40, as into an account without a limit. −400 + 40 and 500 − 40.
  same(amounts(PEFI), [-360, 460], "pefi");
  // pefigo: min(300 − 500, −40) = −200. −400 + 200 and 500 − 200.
  same(amounts(PEFIGO), [-200, 300], "pefigo");
});

test("in every future on its own: one above the limit gets nothing, one below it is filled up", () => {
  // The account holds between 200 and 400 with a limit of 300, and 1,000 is sent to it from an account with 1,000.
  const futures = (ways: Ways): [Float64Array, Float64Array, Float64Array] => {
    const from = newAccount("from", withBalance("2027-01-01", u.fixed(1000)));
    const to = newAccount("to", withBalance("2027-01-01", u.uniform(200, 400)), withLimit(300));
    const before = run(WAYS[0]!, 200, "2027-01-02", "2027-01-03", "*-*-*", [from, to], [], 7, ways).end[1]!;
    const { end } = run(WAYS[0]!, 200, "2027-01-02", "2027-01-03", "*-*-*", [from, to], [newTransfer(from.id, to.id, 1, "2027-01-02", withFixed(u.fixed(1000)))], 7, ways);
    assert.ok(before.kind === "empirical" && end[0]!.kind === "empirical" && end[1]!.kind === "empirical");
    return [before.samples, end[0]!.samples, end[1]!.samples];
  };
  const [held, from, to] = futures(PEFI);
  let [over, under] = [0, 0];
  held.forEach((before, i) => {
    assert.ok(before >= 200 && before < 400);
    // Below 300 it is filled up to 300 and the other account pays the difference. Above, both keep what they had.
    const fill = before < 300 ? 300 - before : 0;
    if (fill > 0) under++;
    else over++;
    assert.ok(near(to[i]!, before + fill) && near(from[i]!, 1000 - fill), `future ${i}: ${before} became ${to[i]}, and 1000 became ${from[i]}`);
  });
  assert.ok(over > 50 && under > 50, `${over} futures above the limit and ${under} below it`);
  // pefigo brings every future to 300, also from above: the sender then has more than its 1,000.
  const [heldGo, fromGo, toGo] = futures(PEFIGO);
  heldGo.forEach((before, i) => assert.ok(near(toGo[i]!, 300) && near(fromGo[i]!, 1000 - (300 - before)), `future ${i}`));
  assert.ok(fromGo.some((balance) => balance > 1000));
});

const ids = { checking: "acc-checking-01", buffer: "acc-buffer-0002", savings: "acc-savings-003", fill: "transfer-fill-0123456789abcdef01", sweep: "transfer-sweep-0123456789abcdef0" };

/**
 * Checking has 40,000, the Buffer 12,000 with an upper limit of 10,000, and
 * Savings nothing. On the 25th 1,000 goes from Checking to the Buffer, and
 * then half of what Checking holds goes to Savings.
 */
function limited() {
  const start = dayOf("2026-06-01");
  return bookOfTables({
    account: [row.account(ids.checking, { name: "Checking" }), row.account(ids.buffer, { name: "Buffer", balance_upper_limit: 10000 }), row.account(ids.savings, { name: "Savings" })],
    account_snapshot: [row.snapshot(ids.checking, start, "fixed(40000)"), row.snapshot(ids.buffer, start, "fixed(12000)"), row.snapshot(ids.savings, start, "fixed(0)")],
    transfer_template: [
      row.transfer(ids.fill, { name: "Fill the buffer", from_account_id: ids.checking, to_account_id: ids.buffer, amount_fixed: "fixed(1000)", recurrence: "*-*-25", priority: 1, start_date: 0, created_at: 1767182400 }),
      row.transfer(ids.sweep, { name: "Sweep", from_account_id: ids.checking, to_account_id: ids.savings, amount_type: "percent", amount_fixed: "fixed(0)", amount_percent: 0.5, recurrence: "*-*-25", priority: 2, start_date: 0, created_at: 1767182401 }),
    ],
  });
}

const householdOf = (ways?: Ways) => {
  const book = limited();
  return household(book, givenOf({ today: dayOf("2026-06-15"), tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways }));
};

test("a household's forecast: the Buffer above its limit keeps its money, and the sweep takes half of what Checking really has", () => {
  const balances = (ways?: Ways) => {
    const prepared = prepareForecast(householdOf(ways), { through: "2026-07-01", interval: "*-07-01", groupBy: "none", quantiles: [], samples: 8 });
    const run = runOf(prepared);
    while (!run.done) run.step();
    const result = run.result();
    return Object.fromEntries(result.series.map((s) => [s.id, s.mean[0]!]));
  };
  // The app's way, without anything said. Nothing goes to the Buffer. Half of 40,000 is swept.
  const pefi = balances();
  assert.ok(near(pefi[id(ids.buffer)]!, 12000) && near(pefi[id(ids.checking)]!, 20000) && near(pefi[id(ids.savings)]!, 20000), JSON.stringify(pefi));
  // pefigo: min(10,000 − 12,000, 1,000) = −2,000 goes to the Buffer, so Checking has 42,000, and half of that is swept.
  const pefigo = balances(PEFIGO);
  assert.ok(near(pefigo[id(ids.buffer)]!, 10000) && near(pefigo[id(ids.checking)]!, 21000) && near(pefigo[id(ids.savings)]!, 21000), JSON.stringify(pefigo));
});

test("Payday and the Transfer Calculator count the same way as the forecast", () => {
  const day = dayOf("2026-06-25");
  const sweep = (ways?: Ways) => payday(householdOf(ways), day).transfers.find((t) => t.id === id(ids.sweep))!.amount;
  // Half of 40,000, and with pefigo's 2,000 back from the Buffer, half of 42,000.
  assert.equal(sweep(), 20000);
  assert.equal(sweep(PEFIGO), 21000);
  // What goes into an account with a limit is still not one number to either, so it is left out of the moves (as in pefigo).
  for (const ways of [undefined, PEFIGO]) {
    const p = payday(householdOf(ways), day);
    assert.equal(p.transfers.find((t) => t.id === id(ids.fill))!.amount, null);
    assert.equal(p.incomplete, true);
    assert.deepEqual(p.moves, [{ from: id(ids.checking), to: id(ids.savings), amount: ways === undefined ? 20000 : 21000 }]);
    assert.equal(transferCalculator(householdOf(ways), day).ready, false);
  }
});
