// Measures the forecast engine. Not a test: run it with
//   node web/test/calc-engine-bench.ts [paths ...]
// It prints the time of the hot loop for each way of sampling, and of a large made-up household.
import { dayOf } from "../src/calc/day.ts";
import type { Speed } from "../src/calc/engine/chunk.ts";
import { ForecastRun } from "../src/calc/engine/run.ts";
import type { AccountInput, ForecastInput, Mode, TransferInput } from "../src/calc/engine/types.ts";
import * as u from "../src/calc/uncertain.ts";

const START = dayOf("2027-01-01");
const YEARS = 30;
const END = dayOf(`${2027 + YEARS}-01-01`);

const always = { start: 0, end: null };
const snapshot = (balance: u.Value) => [{ day: START, balance }];

/** Accounts that only grow, reported monthly: the loop over futures, days and accounts, and little else. */
export function growing(accounts: number, growth: "fixed" | "lognormal" | "uncertain lognormal"): ForecastInput {
  return {
    start: START,
    end: END,
    interval: "*-*-01",
    accounts: Array.from({ length: accounts }, (_, i): AccountInput => ({
      id: `account ${i}`,
      snapshots: snapshot(u.normal(100_000 + 1_000 * i, 10_000)),
      growth: {
        kind: "models",
        models: [
          growth === "fixed"
            ? { kind: "fixed", ...always, annualRate: u.fixed(0.03) }
            : growth === "lognormal"
              ? { kind: "lognormal", ...always, annualRate: u.fixed(0.07), annualVolatility: u.fixed(0.15) }
              : { kind: "lognormal", ...always, annualRate: u.normal(0.09, 0.02), annualVolatility: u.normal(0.23, 0.03) },
        ],
      },
    })),
    transfers: [],
  };
}

/**
 * A large household: 25 accounts, 2 salaries in parts, 26 bills and about 60
 * recurring transfers, over 30 years. All of it is made up.
 */
export function household(): ForecastInput {
  const accounts: AccountInput[] = [];
  const transfers: TransferInput[] = [];
  const account = (id: string, balance: u.Value, more: Partial<AccountInput> = {}) => {
    accounts.push({ id, snapshots: snapshot(balance), ...more });
    return id;
  };
  const transfer = (from: string, to: string, amount: TransferInput["amount"], recurrence: string, priority: number, more: Partial<TransferInput> = {}) => {
    transfers.push({ id: `transfer ${transfers.length}`, fromAccountId: from, toAccountId: to, amount, priority, recurrence, from: 0, to: null, enabled: true, ...more });
  };
  const amount = (value: u.Value): TransferInput["amount"] => ({ kind: "fixed", amount: value });
  // A mapped amount that is one number, as a gross salary's net pay is.
  const worked = (value: number) => amount(u.mapped([], () => value));
  const market = (rate: u.Value, volatility: u.Value) => ({ kind: "models" as const, models: [{ kind: "lognormal" as const, ...always, annualRate: rate, annualVolatility: volatility }] });
  const interest = (rate: number) => ({ kind: "models" as const, models: [{ kind: "fixed" as const, ...always, annualRate: u.fixed(rate) }] });
  const isk = { kind: "isk" as const, params: [{ from: 0, schablonRanta: 0.0355, fribelopp: 300_000 }] };

  const checking = [account("checking 1", u.fixed(42_000)), account("checking 2", u.fixed(31_000))];
  const shared = account("shared", u.fixed(18_000));
  const bills = account("bills", u.fixed(25_000), { upperLimit: u.fixed(60_000) });
  const buffer = account("buffer", u.fixed(150_000), { growth: interest(0.025), cashFlow: { frequency: "*-12-31", destinationId: "" } });
  const savings = [1, 2, 3].map((i) => account(`savings ${i}`, u.fixed(40_000 * i), { growth: interest(0.02 + 0.005 * i), cashFlow: { frequency: "*-12-31", destinationId: "" } }));
  // The owner's kind of market account: a yearly return and volatility that are themselves uncertain.
  const funds = [1, 2, 3, 4, 5, 6].map((i) => account(`fund ${i}`, u.fixed(120_000 * i), { growth: market(u.normal(0.09, 0.02), u.normal(0.23, 0.03)), tax: i <= 3 ? isk : undefined }));
  const pensions = [1, 2, 3, 4].map((i) => account(`pension ${i}`, u.fixed(300_000 + 90_000 * i), { growth: market(u.normal(0.07, 0.015), u.normal(0.16, 0.02)) }));
  const bonds = account("bonds", u.fixed(200_000), { growth: market(u.fixed(0.03), u.fixed(0.05)) });
  account("house", u.normal(5_200_000, 250_000), { growth: market(u.fixed(0.03), u.fixed(0.06)) });
  account("cabin", u.uniform(1_400_000, 1_700_000), { growth: interest(0.02) });
  const loans = [1, 2, 3].map((i) => account(`mortgage ${i}`, u.fixed(-900_000 - 150_000 * i), { growth: interest(0.035 + 0.002 * i), cashFlow: { frequency: "*-*-28", destinationId: shared } }));
  const car = account("car loan", u.fixed(-180_000), { growth: interest(0.06), cashFlow: { frequency: "*-*-28", destinationId: shared } });
  const children = account("children", u.fixed(60_000), { growth: market(u.fixed(0.06), u.fixed(0.15)) });

  // 2 salaries, each in 4 parts over the years, with a pension payment.
  checking.forEach((to, person) => {
    for (let part = 0; part < 4; part++) {
      const from = dayOf(`${2027 + part * 8}-01-01`);
      const until = part === 3 ? null : dayOf(`${2027 + (part + 1) * 8}-01-01`);
      transfer("", to, worked(38_000 + 2_500 * part + 4_000 * person), "*-*-25", 1, { from, to: until });
      transfer("", pensions[person]!, worked(4_500 + 400 * part), "*-*-25", 1, { from, to: until });
    }
  });
  // 26 bills from the bills account: some by the month, some by the quarter or the year, some uncertain.
  for (let i = 0; i < 26; i++) {
    const recurrence = i % 5 === 0 ? `*-${String((i % 12) + 1).padStart(2, "0")}-27` : i % 7 === 0 ? "*-*/3-27" : "*-*-27";
    const value = i % 6 === 0 ? u.uniform(300 + 40 * i, 500 + 60 * i) : i % 9 === 0 ? u.mapped([], () => (5_000 + 100 * i) / 12) : u.fixed(250 + 75 * i);
    transfer(bills, "", amount(value), recurrence, 5);
  }
  // About 20 more recurring transfers between the accounts.
  checking.forEach((from, person) => {
    transfer(from, shared, amount(u.fixed(14_000)), "*-*-25", 2);
    transfer(from, bills, amount(u.fixed(9_000)), "*-*-25", 2);
    transfer(from, buffer, { kind: "percent", percent: 0.1 }, "*-*-26", 3);
    transfer(from, funds[person]!, amount(u.fixed(3_000)), "*-*-26", 3);
    transfer(from, funds[person + 2]!, amount(u.fixed(2_000)), "*-*-26", 3);
    transfer(from, savings[person]!, amount(u.fixed(1_500)), "*-*-26", 3);
    transfer(from, "", amount(u.normal(9_000, 1_500)), "*-*-28", 4);
  });
  loans.forEach((loan, i) => transfer(shared, loan, amount(u.fixed(2_500 + 500 * i)), "*-*-28", 2));
  transfer(shared, car, amount(u.fixed(2_800)), "*-*-28", 2, { to: dayOf("2033-01-01") });
  transfer(shared, "", amount(u.uniform(11_000, 15_000)), "*-*-01", 4);
  transfer(shared, children, amount(u.fixed(1_000)), "*-*-01", 3);
  transfer(buffer, savings[2]!, { kind: "percent", percent: 0.02 }, "*-01-02", 6);
  transfer(funds[4]!, checking[0]!, amount(u.fixed(60_000)), "*-06-01", 6, { from: dayOf("2040-01-01") });
  transfer(bonds, checking[1]!, { kind: "percent", percent: 0.04 }, "*-06-01", 6, { from: dayOf("2045-01-01") });
  return { start: START, end: END, interval: "*-*-01", accounts, transfers };
}

interface Timing {
  readonly ms: number;
  /** After the first chunk of futures, which is when there is a forecast to show. */
  readonly firstMs: number;
}

/** A way to run: the mode, and for futures whether several days are taken at once (the default) or each day by itself. */
interface Way {
  readonly name: string;
  readonly mode: Mode;
  readonly speed?: Speed;
}

const WAYS: readonly Way[] = [
  { name: "paths", mode: "paths" },
  { name: "paths day by day", mode: "paths", speed: "daily" },
  { name: "redraw", mode: "redraw" },
];

export function time(input: ForecastInput, way: Way, samples: number): Timing {
  const began = performance.now();
  const run = new ForecastRun(input, { mode: way.mode, samples, seed: 1, quantiles: [0.1, 0.5, 0.9] }, { speed: way.speed });
  let firstMs = 0;
  while (!run.done) {
    if (run.step() && firstMs === 0) firstMs = performance.now() - began;
  }
  run.result();
  return { ms: performance.now() - began, firstMs };
}

function main(sizes: number[]): void {
  const days = END - START;
  console.log(`node ${process.version}, ${days} days`);
  for (const growth of ["fixed", "lognormal", "uncertain lognormal"] as const) {
    for (const way of WAYS) {
      const input = growing(10, growth);
      time(input, way, 256);
      const samples = 1000;
      // The best of three, as other programs on the machine only ever make it slower.
      const ms = Math.min(...[1, 2, 3].map(() => time(input, way, samples).ms));
      console.log(`${growth} growth, ${way.name}: ${((ms * 1e6) / (samples * days * 10)).toFixed(1)} ns per future, day and account`);
    }
  }
  const input = household();
  console.log(`household: ${input.accounts.length} accounts, ${input.transfers.length} transfers`);
  for (const samples of sizes) {
    for (const way of WAYS) {
      const { ms, firstMs } = time(input, way, samples);
      console.log(`household, ${samples} ${way.name}: ${(ms / 1000).toFixed(2)} s, first chunk after ${(firstMs / 1000).toFixed(2)} s, ${((ms * 1e6) / (samples * days * input.accounts.length)).toFixed(1)} ns per future, day and account`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.length > 2 ? process.argv.slice(2).map(Number) : [1000, 10_000]);
