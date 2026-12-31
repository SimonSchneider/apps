// What a Startup Share account's page shows as its balance, which has no recorded vectors of its own. The answers are pefigo's CalculateStartupShareBalance.
import assert from "node:assert/strict";
import { test } from "node:test";
import { shareBalance } from "../src/calc/shares.ts";

test("owned shares are worth their part of the valuation, discounted, less the tax on the gain", () => {
  const balances: [valuation: number, owned: number, price: number, taxRate: number, total: number, discount: number, balance: number][] = [
    [1e6, 100, 10, 0.3, 1000, 1, 70300],
    [4e6, 100, 10, 0.3, 1250, 0.8, 179500],
    [2.5e6, 400, 25, 0.25, 12500, 0.8, 50500],
    [3e6, 1500, 60, 0.3, 36000, 0.5, 62500],
    // Shares that cost more than they are worth: a loss is not taxed.
    [1e6, 100, 2000, 0.3, 1000, 1, 100000],
    // More shares sold than owned.
    [1e6, -50, 10, 0.3, 1000, 1, -50000],
    // No shares in total.
    [1e6, 100, 10, 0.3, 0, 1, NaN],
  ];
  for (const [valuation, ownedShares, purchasePricePerShare, taxRate, total, discount, balance] of balances) {
    assert.ok(Object.is(shareBalance(valuation, { ownedShares, purchasePricePerShare }, taxRate, total, discount), balance), `${valuation} ${ownedShares}`);
  }
});
