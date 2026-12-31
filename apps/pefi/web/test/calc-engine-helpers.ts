// What the engine's tests share: pefigo's own test helpers (pkg/finance/core_test.go), and ways to run a forecast.
import { type Day, dateOf, dayOf } from "../src/calc/day.ts";
import { Chunk, type Speed } from "../src/calc/engine/chunk.ts";
import { GoRand } from "../src/calc/engine/gorand.ts";
import { paths } from "../src/calc/engine/paths.ts";
import { plan } from "../src/calc/engine/plan.ts";
import { Sfc32 } from "../src/calc/engine/random.ts";
import type { AccountInput, ForecastInput, TaxModel, TransferInput } from "../src/calc/engine/types.ts";
import type { GrowthModel } from "../src/calc/growth.ts";
import * as u from "../src/calc/uncertain.ts";
import type { Value } from "../src/calc/uncertain.ts";
import { PEFIGO, type Ways } from "../src/calc/ways.ts";

type Writable<T> = { -readonly [K in keyof T]: T[K] };
export type TestAccount = Writable<AccountInput> & { snapshots: { day: Day; balance: Value }[] };
export type TestTransfer = Writable<TransferInput>;

let made = 0;

export function newAccount(name: string, ...features: ((account: TestAccount) => void)[]): TestAccount {
  const account: TestAccount = { id: `'${name}'(${made++})`, snapshots: [] };
  for (const feature of features) feature(account);
  return account;
}

/** A growth model without dates applies from pefigo's day 0 on. */
const always = { start: 0, end: null };

export const withInterest = (annualRate: Value, paymentDate: string, payoutAccountId: string) => (account: TestAccount) => {
  account.growth = { kind: "models", models: [{ kind: "fixed", ...always, annualRate }] };
  account.cashFlow = { frequency: paymentDate, destinationId: payoutAccountId };
};

export const withLogNormGrowth = (annualRate: Value, annualVolatility: Value) => (account: TestAccount) => {
  account.growth = { kind: "models", models: [{ kind: "lognormal", ...always, annualRate, annualVolatility }] };
};

export const withFixedGrowth = (annualRate: Value) => (account: TestAccount) => {
  account.growth = { kind: "models", models: [{ kind: "fixed", ...always, annualRate }] };
};

/** Lognormal growth without a volatility. */
export const withGrowthModel = (annualRate: Value) => (account: TestAccount) => {
  account.growth = { kind: "models", models: [{ kind: "lognormal", ...always, annualRate }] };
};

export const withModels = (...models: GrowthModel[]) => (account: TestAccount) => {
  account.growth = { kind: "models", models };
};

export const withBalance = (day: Day | string, balance: Value) => (account: TestAccount) => {
  account.snapshots.push({ day: typeof day === "string" ? dayOf(day) : day, balance });
};

export const withTaxModel = (create: () => TaxModel) => (account: TestAccount) => {
  account.tax = { kind: "custom", create };
};

export function newTransfer(from: string, to: string, priority: number, recurrence: string, ...features: ((transfer: TestTransfer) => void)[]): TestTransfer {
  const transfer: TestTransfer = { id: `transfer ${made++}`, fromAccountId: from, toAccountId: to, amount: { kind: "fixed", amount: u.fixed(0) }, priority, recurrence, from: 0, to: null, enabled: true };
  for (const feature of features) feature(transfer);
  return transfer;
}

export const withFixed = (amount: Value) => (transfer: TestTransfer) => {
  transfer.amount = { kind: "fixed", amount };
};

export const withPercent = (percent: number) => (transfer: TestTransfer) => {
  transfer.amount = { kind: "percent", percent };
};

/** A way to run a forecast: how samples are drawn, and from which random numbers. */
export interface Way {
  readonly name: string;
  config(seed: number, samples: number): u.Config;
  readonly mode: "paths" | "redraw";
  readonly speed?: Speed;
}

export const WAYS: readonly Way[] = [
  { name: "following each future", mode: "paths", config: (seed, samples) => paths(new Sfc32(seed), samples) },
  { name: "redrawing as pefigo", mode: "redraw", config: (seed, samples) => u.redraw(new Sfc32(seed), samples) },
  // Every sample kept and drawn with Go's own random numbers: pefigo itself, step for step.
  { name: "redrawing with pefigo's own random numbers", mode: "redraw", config: (seed, samples) => u.redraw(new GoRand(seed), samples, true) },
];

export interface Report {
  readonly day: string;
  readonly balances: Map<string, Value>;
}

export interface Charge {
  readonly from: string;
  readonly to: string;
  readonly day: string;
  readonly amount: Value;
}

/**
 * Runs a forecast from start up to, but not on, end, in one chunk, and returns its reports and the transfers it charged, in order.
 * pefigo's way unless another is given: most of what uses it is pefigo's own tests.
 */
export function run(way: Way, samples: number, start: string, end: string, interval: string, accounts: readonly AccountInput[], transfers: readonly TransferInput[] = [], seed = 1, ways: Ways = PEFIGO): { reports: Report[]; charges: Charge[]; end: Value[] } {
  return runInput(way, samples, { start: dayOf(start), end: dayOf(end), interval, accounts, transfers, ways }, seed);
}

export function runInput(way: Way, samples: number, input: ForecastInput, seed = 1): { reports: Report[]; charges: Charge[]; end: Value[] } {
  const p = plan(input, undefined);
  const reports: Report[] = [];
  const charges: Charge[] = [];
  const chunk = new Chunk(
    p,
    way.config(seed, samples),
    way.mode,
    {
      report: (index, balances) => reports.push({ day: dateOf(p.reportDays[index]!), balances: new Map(input.accounts.map((a, i) => [a.id, balances[i]!])) }),
      transfer: (from, to, day, amount) => charges.push({ from, to, day: dateOf(day), amount }),
    },
    way.speed,
  );
  chunk.advance(Infinity);
  // end: the balances the accounts are left with.
  return { reports, charges, end: chunk.accounts.map((a) => a.balance) };
}

/** pefigo's near: within 1e-9 of the size. */
export function near(got: number, want: number): boolean {
  return Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));
}

/** pefigo's isAround: a list of samples has the target within the middle 95 % of them, and any other value within 2 % of its mean. */
export function isAround(value: Value, target: number): boolean {
  if (value.kind !== "empirical" && value.kind !== "repeated") return u.mean(value) * 0.98 <= target && target <= u.mean(value) * 1.02;
  const q = u.quantiles(value);
  return q(0.025) <= target && target <= q(0.975);
}

/**
 * A made-up household with one of everything the fast ways of the engine
 * treat differently: every kind of growth with fixed and uncertain rates,
 * balances that are one number and balances that are spread, payouts, an ISK,
 * a limit, and transfers of every kind.
 */
export function zoo(interval = "*-*-01"): ForecastInput {
  const from = dayOf("2027-01-15");
  const accounts: AccountInput[] = [];
  const account = (id: string, balance: Value, more: Partial<AccountInput> = {}) => accounts.push({ id, snapshots: [{ day: from, balance }], ...more });
  const fixedGrowth = (annualRate: Value): AccountInput["growth"] => ({ kind: "models", models: [{ kind: "fixed", ...always, annualRate }] });
  const market = (annualRate: Value, annualVolatility?: Value): AccountInput["growth"] => ({ kind: "models", models: [{ kind: "lognormal", ...always, annualRate, annualVolatility }] });
  const isk: AccountInput["tax"] = { kind: "isk", params: [{ from: 0, schablonRanta: 0.0355, fribelopp: 300_000 }] };

  account("cash", u.fixed(50_000));
  account("spread cash", u.normal(20_000, 3_000));
  account("savings", u.fixed(100_000), { growth: fixedGrowth(u.fixed(0.02)), cashFlow: { frequency: "*-*-28", destinationId: "cash" } });
  account("spread savings", u.uniform(50_000, 60_000), { growth: fixedGrowth(u.fixed(0.03)) });
  account("uniform rate", u.fixed(10_000), { growth: fixedGrowth(u.uniform(0.01, 0.05)) });
  account("normal rate", u.normal(10_000, 500), { growth: fixedGrowth(u.normal(0.03, 0.01)), cashFlow: { frequency: "*-12-31", destinationId: "" } });
  account("fund", u.fixed(200_000), { growth: market(u.fixed(0.07), u.fixed(0.15)) });
  account("uncertain fund", u.fixed(300_000), { growth: market(u.normal(0.09, 0.02), u.normal(0.23, 0.03)), tax: isk });
  account("uncertain return", u.fixed(80_000), { growth: market(u.normal(0.06, 0.02), u.fixed(0.12)) });
  account("uncertain volatility", u.normal(90_000, 9_000), { growth: market(u.fixed(0.05), u.normal(0.2, 0.04)), cashFlow: { frequency: "*-*/3-01", destinationId: "cash" } });
  account("uniform fund", u.fixed(70_000), { growth: market(u.uniform(0.02, 0.08), u.uniform(0.1, 0.2)) });
  account("still", u.fixed(40_000), { growth: market(u.fixed(0.04)) });
  account("still, uncertain return", u.fixed(40_000), { growth: market(u.normal(0.04, 0.01), u.fixed(0)) });
  account("volatility that isn't valid", u.uniform(10_000, 11_000), { growth: market(u.fixed(0.05), u.normal(0.2, 0)) });
  account("limited", u.fixed(1_000), { upperLimit: u.fixed(30_000) });
  account("two models", u.normal(60_000, 2_000), {
    growth: {
      kind: "models",
      models: [
        { kind: "fixed", start: 0, end: dayOf("2028-03-10"), annualRate: u.fixed(0.02) },
        { kind: "lognormal", start: dayOf("2028-03-10"), end: null, annualRate: u.fixed(0.06), annualVolatility: u.fixed(0.2) },
      ],
    },
  });

  const transfers: TransferInput[] = [];
  const transfer = (fromAccountId: string, toAccountId: string, amount: TransferInput["amount"], recurrence: string, priority: number) => {
    transfers.push({ id: `transfer ${transfers.length}`, fromAccountId, toAccountId, amount, priority, recurrence, from: 0, to: null, enabled: true });
  };
  const amount = (value: Value): TransferInput["amount"] => ({ kind: "fixed", amount: value });
  transfer(
    "",
    "cash",
    amount(u.mapped([], () => 30_000)),
    "*-*-25",
    1,
  );
  transfer("cash", "fund", amount(u.fixed(2_000)), "*-*-26", 2);
  transfer("cash", "uncertain fund", amount(u.fixed(3_000)), "*-*-26", 2);
  transfer("cash", "limited", amount(u.fixed(5_000)), "*-*-26", 2);
  transfer("spread cash", "", amount(u.normal(1_000, 100)), "*-*-05", 1);
  transfer("fund", "cash", { kind: "percent", percent: 0.01 }, "*-06-01", 1);
  transfer("spread cash", "spread savings", { kind: "percent", percent: 0.05 }, "*-*-15", 1);
  transfer("cash", "", amount(u.uniform(8_000, 12_000)), "*-*-28", 3);
  transfer("uncertain volatility", "still, uncertain return", amount(u.fixed(500)), "*-*-10", 1);
  return { start: from, end: dayOf("2029-02-20"), interval, accounts, transfers };
}

/** The accounts of the zoo that hold one number in every future: nothing uncertain reaches them. */
export const ZOO_FIXED = ["savings", "still", "limited"];
