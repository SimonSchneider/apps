import assert from "node:assert/strict";
import { dayOf } from "../src/calc/day.ts";
import { startupGrowthOfDay, StartupShares } from "../src/calc/shares.ts";
import { fixed, goConfig, mean } from "../src/calc/uncertain.ts";
import { keys, num, same, vectors } from "./calc-vectors.ts";

const file = vectors("startup_shares");

interface Scenario {
  name: string;
  tax_rate: unknown;
  discount_factor: unknown;
  start: unknown;
  steps: unknown[];
}

interface Step {
  round?: unknown;
  changes?: unknown[];
  options?: unknown[];
  after: unknown;
}

interface Move {
  id: string;
  amount: number;
  out: boolean;
}

/** The day's money, moved as the forecast does it: by account, then by amount. Go's sort is stable, as JavaScript's is. */
function settle(moves: Move[], balances: Map<string, number>): void {
  const signed = (m: Move) => (m.out ? -m.amount : m.amount);
  moves.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : signed(a) - signed(b)));
  for (const m of moves) balances.set(m.id, m.out ? balances.get(m.id)! - m.amount : balances.get(m.id)! + m.amount);
}

function sameState(shares: StartupShares, growth: number, cash: Map<string, number>, expected: unknown): void {
  const want = keys<Record<string, unknown>>(expected, ["total_shares", "owned_shares", "valuation", "purchase_price_per_share", "price_per_share", "balance", "growth"], ["cash"]);
  same(shares.totalShares, want["total_shares"], "total_shares");
  same(shares.ownedShares, want["owned_shares"], "owned_shares");
  same(shares.valuation, want["valuation"], "valuation");
  same(shares.purchasePricePerShare, want["purchase_price_per_share"], "purchase_price_per_share");
  same(shares.pricePerShare(), want["price_per_share"], "price_per_share");
  same(shares.balance(), want["balance"], "balance");
  same(growth, want["growth"], "growth");
  // cash has every account a share change or an option of the day names, moved or not.
  const wantCash = (want["cash"] ?? {}) as Record<string, unknown>;
  assert.deepEqual([...cash.keys()].sort(), Object.keys(wantCash).sort(), "the accounts of cash");
  for (const [id, balance] of cash) same(balance, wantCash[id], `cash of ${id}`);
}

const config = goConfig(0, 100);

file.section("scenarios", (vector) => {
  const scenario = keys<Scenario>(vector, ["name", "tax_rate", "discount_factor", "start", "steps"]);
  const start = keys<Record<string, unknown>>(scenario.start, ["total_shares", "owned_shares", "valuation", "purchase_price_per_share", "price_per_share", "balance", "growth"]);
  const shares = new StartupShares({
    totalShares: num(start["total_shares"]),
    ownedShares: num(start["owned_shares"]),
    valuation: num(start["valuation"]),
    purchasePricePerShare: num(start["purchase_price_per_share"]),
    taxRate: num(scenario.tax_rate),
    discountFactor: num(scenario.discount_factor),
  });
  sameState(shares, 0, new Map(), scenario.start);

  let day = dayOf("2026-01-01");
  for (const [i, s] of scenario.steps.entries()) {
    const step = keys<Step>(s, ["after"], ["round", "changes", "options"]);
    day++;
    const cash = new Map<string, number>();
    if (step.round !== undefined) {
      const round = keys<Record<string, unknown>>(step.round, ["valuation", "pre_money_shares", "investment"]);
      shares.rounds.set(day, { valuation: num(round["valuation"]), preMoneyShares: num(round["pre_money_shares"]), investment: num(round["investment"]) });
    }
    if (step.changes !== undefined) {
      shares.shareChanges.set(
        day,
        step.changes.map((c) => {
          const change = keys<Record<string, unknown>>(c, ["delta_shares", "total_price"], ["cash_account"]);
          const cashAccountId = change["cash_account"] as string | undefined;
          if (cashAccountId) cash.set(cashAccountId, 0);
          return { deltaShares: num(change["delta_shares"]), totalPrice: num(change["total_price"]), cashAccountId };
        }),
      );
    }
    if (step.options !== undefined) {
      shares.options.set(
        day,
        step.options.map((o) => {
          const option = keys<Record<string, unknown>>(o, ["shares", "strike_price_per_share", "source_account"]);
          const sourceAccountId = option["source_account"] as string;
          cash.set(sourceAccountId, 0);
          return { shares: num(option["shares"]), strikePricePerShare: num(option["strike_price_per_share"]), sourceAccountId };
        }),
      );
    }

    const moves: Move[] = [];
    // The account's balance in the forecast is what its shares were worth before the day.
    const before = fixed(shares.balance());
    const growth = mean(
      startupGrowthOfDay(
        config,
        shares,
        day,
        (id) => {
          assert.ok(cash.has(id), `no account ${id}`);
          return { moveAfterGrowth: (amount, out) => void moves.push({ id, amount, out }) };
        },
        before,
      ),
    );
    settle(moves, cash);
    try {
      sameState(shares, growth, cash, step.after);
    } catch (err) {
      throw new Error(`step ${i}: ${err instanceof Error ? err.message : err}`, { cause: err });
    }
  }
});

file.done();
