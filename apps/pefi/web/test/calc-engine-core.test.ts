// pefigo's pkg/finance/core_test.go and end_date_test.go, run each way.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Day, dayOf, parts } from "../src/calc/day.ts";
import type { TaxModel } from "../src/calc/engine/types.ts";
import * as u from "../src/calc/uncertain.ts";
import { type TestAccount, type TestTransfer, WAYS, type Way, isAround, newAccount, newTransfer, run, withBalance, withFixed, withFixedGrowth, withGrowthModel, withInterest, withLogNormGrowth, withPercent, withTaxModel } from "./calc-engine-helpers.ts";

const startDate = dayOf("2000-01-01");
const firstDate = startDate - 1;

/** pefigo's runPredict: a year and two days from 2000-01-01, 2000 samples, and every account's balance on the last first of a month. */
function runPredict(way: Way, accounts: TestAccount[], transfers: TestTransfer[] = [], seed = 1): Map<string, u.Value> {
  const results = new Map<string, u.Value>();
  for (const report of run(way, 2000, "2000-01-01", "2001-01-02", "*-*-01", accounts, transfers, seed).reports) {
    for (const [id, balance] of report.balances) results.set(id, balance);
  }
  return results;
}

for (const way of WAYS) {
  const t = (name: string, fn: () => void) => test(`${name}, ${way.name}`, fn);

  t("TestMortgageInterestPayments", () => {
    const checking = newAccount("Checking Account", withBalance(firstDate, u.fixed(1000)));
    const mortgage = newAccount("Mortgage Account", withInterest(u.fixed(0.03), "*-*-01", checking.id), withBalance(firstDate, u.fixed(-10000)));
    const bals = runPredict(way, [checking, mortgage]);
    assert.ok(isAround(bals.get(checking.id)!, 700), `checking is ${u.mean(bals.get(checking.id)!)}`);
    assert.equal(u.mean(bals.get(mortgage.id)!), -10000);
    // Nothing here is uncertain, so the balances stay fixed values.
    assert.equal(bals.get(checking.id)!.kind, "fixed");
  });

  t("TestSavingsAccountInterestPayments", () => {
    const savings = newAccount("Savings Account", withLogNormGrowth(u.fixed(0.04), u.fixed(0.04)), withBalance(firstDate, u.fixed(1000)));
    for (const seed of [1, 2, 3]) {
      const bal = runPredict(way, [savings], [], seed).get(savings.id)!;
      assert.equal(bal.kind, "empirical");
      assert.ok(isAround(bal, 1040), `savings is ${u.mean(bal)}`);
    }
  });

  t("TestTransfersToAndFromExternal", () => {
    const salary = newAccount("Salary Account");
    const income = newTransfer("", salary.id, 1, "*-*-25", withFixed(u.fixed(1000)));
    assert.equal(u.mean(runPredict(way, [salary], [income]).get(salary.id)!), 12000);
  });

  t("TestTransfersBetweenAccounts", () => {
    const checking = newAccount("Checking Account", withBalance(firstDate, u.fixed(13000)));
    const savings = newAccount("Savings Account");
    const saving = newTransfer(checking.id, savings.id, 1, "*-*-25", withFixed(u.fixed(1000)));
    const bals = runPredict(way, [checking, savings], [saving]);
    assert.equal(u.mean(bals.get(checking.id)!), 1000);
    assert.equal(u.mean(bals.get(savings.id)!), 12000);
  });

  t("TestRealEstateAppreciation", () => {
    const realEstate = newAccount("Real Estate", withBalance(firstDate, u.uniform(99_000, 101_000)), withGrowthModel(u.uniform(0.0, 0.06)));
    for (const seed of [1, 2, 3]) {
      const bal = runPredict(way, [realEstate], [], seed).get(realEstate.id)!;
      assert.equal(bal.kind, "empirical");
      assert.ok(isAround(bal, 103_000), `real estate is ${u.mean(bal)}`);
    }
  });

  t("TestAStaleEntityGrowsFromTheForecastStartNotFromItsSnapshot", () => {
    const checking = newAccount("Checking Account", withBalance(firstDate, u.fixed(1000)));
    const savings = newAccount("Savings Account", withBalance(firstDate - 365, u.fixed(1000)), withFixedGrowth(u.fixed(0.5)));
    const salary = newTransfer("", checking.id, 1, "*-*-25", withFixed(u.fixed(10_000)));
    const transfer = newTransfer(checking.id, savings.id, 1, "*-01-24", withFixed(u.fixed(1000)));
    const bals = runPredict(way, [checking, savings], [salary, transfer]);
    assert.ok(isAround(bals.get(checking.id)!, 1000 + 10_000 * 12 - 1000));
    // The year between its snapshot and the Forecast Start is not counted.
    const target = 1000 * Math.pow(1.5, 367 / 365) + 1000 * Math.pow(1.5, 344 / 365);
    assert.ok(Math.abs(u.mean(bals.get(savings.id)!) - target) <= 0.01, `savings is ${u.mean(bals.get(savings.id)!)}, expected ${target}`);
  });

  /** A hundredth of the balance on every 1 January. */
  const fixedAnnualTax = (rate: number) => (): TaxModel => ({
    apply(_config, day: Day, balance) {
      const date = parts(day);
      return date.month === 1 && date.day === 1 ? u.fixed(u.mean(balance) * rate) : undefined;
    },
  });

  t("TestTaxModelDeductsAnnually", () => {
    const account = newAccount("ISK Account", withBalance(firstDate, u.fixed(100_000)), withTaxModel(fixedAnnualTax(0.01)));
    const bal = runPredict(way, [account]).get(account.id)!;
    assert.ok(isAround(bal, 99_000), `the balance is ${u.mean(bal)}`);
    // Taxed on both 1 Januaries the forecast has.
    assert.equal(u.mean(bal), 100_000 - 1000 - 990);
  });

  t("TestTaxModelWithDeposits", () => {
    const account = newAccount("ISK Account", withBalance(firstDate, u.fixed(100_000)), withTaxModel(fixedAnnualTax(0.01)));
    const deposit = newTransfer("", account.id, 1, "*-*-25", withFixed(u.fixed(1000)));
    const bal = u.mean(runPredict(way, [account], [deposit]).get(account.id)!);
    assert.ok(bal >= 109_000 && bal <= 111_000, `the balance is ${bal}`);
  });

  // end_date_test.go

  t("TestRunForecastChargesATransferFromItsStartDateUpToButNotOnItsEndDate", () => {
    const account = newAccount("Checking", withBalance(firstDate, u.fixed(0)));
    const transfer = newTransfer("", account.id, 1, "*-*-01", withFixed(u.fixed(100)), (tt) => {
      tt.from = dayOf("2000-02-01");
      tt.to = dayOf("2000-04-01");
    });
    const { charges } = run(way, 1, "2000-01-01", "2000-06-01", "*-*-02", [account], [transfer]);
    assert.deepEqual(
      charges.map((c) => c.day),
      ["2000-02-01", "2000-03-01"],
    );
  });

  t("TestRunForecastAppliesADaysTransfersInPriorityOrder", () => {
    const salary = newAccount("Salary", withBalance(firstDate, u.fixed(0)));
    const savings = newAccount("Savings", withBalance(firstDate, u.fixed(0)));
    // Given out of priority order: the income (priority 2) comes before the saving (priority 1).
    const income = newTransfer("", salary.id, 2, "*-*-25", withFixed(u.fixed(4000)));
    const saving = newTransfer(salary.id, savings.id, 1, "*-*-25", withPercent(0.5));
    const { charges } = run(way, 1, "2000-01-01", "2000-02-01", "*-*-28", [salary, savings], [income, saving]);
    const saved = charges.filter((c) => c.to === savings.id && c.day === "2000-01-25");
    // The saving runs before the income, while Salary is still empty.
    assert.equal(saved.length, 1);
    assert.equal(u.mean(saved[0]!.amount), 0);
    assert.deepEqual(
      charges.map((c) => c.to),
      [savings.id, salary.id],
    );
  });
}
