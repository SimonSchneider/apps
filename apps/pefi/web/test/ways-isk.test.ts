// The tax on an ISK by Skatteverket's rule, which pefi counts by, next to
// pefigo's (`iskByQuarterEnd` in calc/ways.ts). The rule, from
// skatteverket.se/investeringssparkonto: the kapitalunderlag is a fourth of
// the value at the start of each quarter and of the year's deposits. The
// skattefria grundnivån comes off it once, and the tax is 30 % of the
// schablonränta on the rest. Every number here is worked out by hand, next to
// the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Day, dateOf, dayOf } from "../src/calc/day.ts";
import { type IskParams, IskTax } from "../src/calc/isk.ts";
import { PEFI, PEFIGO, type Ways, givenOf, household, prepareForecast, ratesOf, runOf } from "../src/calc/plans/index.ts";
import * as u from "../src/calc/uncertain.ts";
import { type TestAccount, WAYS, near, newAccount, newTransfer, run, withBalance, withFixed } from "./calc-engine-helpers.ts";
import { bookOfTables, id } from "./money-made.ts";
import { row } from "./made.ts";

interface Year {
  /** The first day that is run, as a forecast's Forecast Start: the account holds `opens` when it starts. */
  readonly start: string;
  readonly opens: number;
  /** The day after the last one. */
  readonly end: string;
  /** What the account holds when a day is over. */
  balance(date: string): number;
  /** What was paid in on a day. */
  deposit?(date: string): number;
  params(date: string): IskParams;
}

/** The tax a model answers, by the day it answers it on: the days are run as the engine runs them. */
function taxes(ways: Ways, year: Year): Record<string, number> {
  const config = u.goConfig(1, 1);
  const tax = new IskTax((day: Day) => year.params(dateOf(day)), ways);
  tax.open(dayOf(year.start), u.fixed(year.opens));
  const answered: Record<string, number> = {};
  for (let day = dayOf(year.start); day < dayOf(year.end); day++) {
    const date = dateOf(day);
    const got = tax.apply(config, day, u.fixed(year.balance(date)), u.fixed(year.deposit?.(date) ?? 0));
    if (got !== undefined) answered[date] = u.mean(got);
  }
  return answered;
}

const same = (got: Record<string, number>, want: Record<string, number>) => {
  assert.deepEqual(Object.keys(got), Object.keys(want));
  for (const [date, tax] of Object.entries(want)) assert.ok(near(got[date]!, tax), `${date}: got ${got[date]}, want ${tax}`);
};

const flat = (schablonRanta: number, fribelopp: number) => () => ({ schablonRanta, fribelopp });

// What the account holds at the end of a day in 2026: it changes on the last day of each quarter,
// so 400,000 at the start of 1 January, 500,000 of 1 April, 600,000 of 1 July and 700,000 of 1 October.
// It ends the year with 800,000.
const stepped = (date: string) => (date < "2026-03-31" ? 400_000 : date < "2026-06-30" ? 500_000 : date < "2026-09-30" ? 600_000 : date < "2026-12-31" ? 700_000 : 800_000);
// 25,000 paid in on the 15th of February, May, August and November: 100,000 in the year.
const fourDeposits = (date: string) => (/^2026-(02|05|08|11)-15$/.test(date) ? 25_000 : 0);

test("the value at the start of each quarter and the year's deposits, a fourth of it, less the tax-free amount once", () => {
  const year: Year = { start: "2026-01-01", opens: 400_000, end: "2027-01-02", balance: stepped, deposit: fourDeposits, params: flat(0.03, 300_000) };
  // (400,000 + 500,000 + 600,000 + 700,000 + 100,000) / 4 = 575,000. Less 300,000 is 275,000. Times 3 % is 8,250, and 30 % of that 2,475.
  same(taxes(PEFI, year), { "2027-01-01": 2475 });
  // pefigo: what each quarter ended with, each less 300,000: 200,000 + 300,000 + 400,000 + 500,000, and the 100,000. A fourth is 375,000, times 3 % times 30 % is 3,375.
  same(taxes(PEFIGO, year), { "2027-01-01": 3375 });
});

test("what a quarter's first day brings is not in the quarter's value", () => {
  // 100,000 until 50,000 is paid in on 1 April.
  const year: Year = { start: "2026-01-01", opens: 100_000, end: "2027-01-02", balance: (date) => (date < "2026-04-01" ? 100_000 : 150_000), deposit: (date) => (date === "2026-04-01" ? 50_000 : 0), params: flat(0.02, 0) };
  // 1 April starts with 100,000: (100,000 + 100,000 + 150,000 + 150,000 + 50,000) / 4 = 137,500, times 2 % times 30 % = 825.
  same(taxes(PEFI, year), { "2027-01-01": 825 });
  // pefigo has the ends of the quarters: (100,000 + 150,000 + 150,000 + 150,000 + 50,000) / 4 = 150,000, times 0.6 % = 900.
  same(taxes(PEFIGO, year), { "2027-01-01": 900 });
});

test("the tax-free amount comes off the year once, not off every quarter", () => {
  // 100,000 at the start of January and April, 300,000 of July and October, and 150,000 tax-free.
  const low: Year = { start: "2025-01-01", opens: 100_000, end: "2026-01-02", balance: (date) => (date < "2025-06-30" ? 100_000 : 300_000), params: flat(0.02, 150_000) };
  // (100,000 + 100,000 + 300,000 + 300,000) / 4 = 200,000. Less 150,000 is 50,000, times 2 % times 30 % = 300.
  same(taxes(PEFI, low), { "2026-01-01": 300 });
  // pefigo: the ends are 100,000, 300,000, 300,000 and 300,000, each less 150,000: 0 + 150,000 × 3 = 450,000. A fourth is 112,500, times 0.6 % = 675.
  same(taxes(PEFIGO, low), { "2026-01-01": 675 });

  // An account that is empty until 400,000 is paid in on 15 May.
  const late: Year = { start: "2025-01-01", opens: 0, end: "2026-01-02", balance: (date) => (date < "2025-05-15" ? 0 : 400_000), deposit: (date) => (date === "2025-05-15" ? 400_000 : 0), params: flat(0.02, 150_000) };
  // (0 + 0 + 400,000 + 400,000 + 400,000) / 4 = 300,000. Less 150,000 is 150,000, times 0.6 % = 900.
  same(taxes(PEFI, late), { "2026-01-01": 900 });
  // pefigo: (0 + 250,000 + 250,000 + 250,000 + 400,000) / 4 = 287,500, times 0.6 % = 1,725.
  same(taxes(PEFIGO, late), { "2026-01-01": 1725 });
});

test("a kapitalunderlag below the tax-free amount gives no tax, and never a negative one", () => {
  // 100,000 all year and 150,000 tax-free: 100,000 − 150,000 is below zero.
  same(taxes(PEFI, { start: "2025-01-01", opens: 100_000, end: "2026-01-02", balance: () => 100_000, params: flat(0.02, 150_000) }), { "2026-01-01": 0 });
  // Exactly the tax-free amount: nothing above it.
  same(taxes(PEFI, { start: "2025-01-01", opens: 150_000, end: "2026-01-02", balance: () => 150_000, params: flat(0.02, 150_000) }), { "2026-01-01": 0 });
});

test("each year is taxed on 1 January after it, with its own year's schablonränta and tax-free amount", () => {
  // 2025: 2.96 % and 150,000. 2026: 3.55 % and 300,000. The account holds 1,000,000 throughout.
  const params = (date: string) => (date < "2026-01-01" ? { schablonRanta: 0.0296, fribelopp: 150_000 } : { schablonRanta: 0.0355, fribelopp: 300_000 });
  const got = taxes(PEFI, { start: "2025-01-01", opens: 1_000_000, end: "2027-01-02", balance: () => 1_000_000, params });
  // 2025: 4 × 1,000,000 / 4 − 150,000 = 850,000, times 2.96 % = 25,160, and 30 % of that 7,548.
  // 2026: 1,000,000 − 300,000 = 700,000, times 3.55 % = 24,850, and 30 % of that 7,455.
  same(got, { "2026-01-01": 7548, "2027-01-01": 7455 });
});

test("a year that is seen from the middle counts the quarters whose start it saw, and the deposits it saw", () => {
  // 800,000, and 20,000 paid in on 1 August. 3.55 % and 300,000 tax-free.
  const balance = (date: string) => (date < "2026-08-01" ? 800_000 : 820_000);
  const deposit = (date: string) => (date === "2026-08-01" ? 20_000 : 0);
  // From 10 May: the quarters of January and April had started. (0 + 0 + 800,000 + 820,000 + 20,000) / 4 = 410,000. Less 300,000 is 110,000, times 1.065 % = 1,171.50.
  same(taxes(PEFI, { start: "2026-05-10", opens: 800_000, end: "2027-01-02", balance, deposit, params: flat(0.0355, 300_000) }), { "2027-01-01": 1171.5 });
  // From 1 April: what that day starts with is the quarter's value. (0 + 800,000 + 800,000 + 820,000 + 20,000) / 4 = 610,000. Less 300,000 is 310,000, times 1.065 % = 3,301.50.
  same(taxes(PEFI, { start: "2026-04-01", opens: 800_000, end: "2027-01-02", balance, deposit, params: flat(0.0355, 300_000) }), { "2027-01-01": 3301.5 });
  // From 31 December: the old year is taxed on nothing, and what its last day ends with is the new year's first value, not the old year's.
  // 2027: 4 × 820,000 / 4 − 300,000 = 520,000, times 1.065 % = 5,538.
  same(taxes(PEFI, { start: "2026-12-31", opens: 820_000, end: "2028-01-02", balance: () => 820_000, params: flat(0.0355, 300_000) }), { "2027-01-01": 0, "2028-01-01": 5538 });
  // pefigo counts 31 December as the old year's last quarter: (820,000 − 300,000) / 4 = 130,000, times 1.065 % = 1,384.50. And the same 5,538 for the full year.
  same(taxes(PEFIGO, { start: "2026-12-31", opens: 820_000, end: "2028-01-02", balance: () => 820_000, params: flat(0.0355, 300_000) }), { "2027-01-01": 1384.5, "2028-01-01": 5538 });
});

test("a model that starts on 1 January answers nothing that day, and the whole year a year later", () => {
  const got = taxes(PEFI, { start: "2026-01-01", opens: 500_000, end: "2027-01-02", balance: () => 500_000, params: flat(0.03, 300_000) });
  // 500,000 − 300,000 = 200,000, times 3 % times 30 % = 1,800.
  same(got, { "2027-01-01": 1800 });
});

const withIsk = (schablonRanta: number, fribelopp: number) => (account: TestAccount) => {
  account.tax = { kind: "isk", params: [{ from: 0, schablonRanta, fribelopp }] };
};

test("in a forecast: the Starting Balance is the first quarter's value, and the tax leaves the account on 1 January", () => {
  // An ISK with 1,000,000 on 1 January 2026, and 10,000 paid in on the 15th of every month. 3 % and 300,000 tax-free. It doesn't grow.
  // At the start of 1 January 1,000,000, of 1 April 1,030,000, of 1 July 1,060,000 and of 1 October 1,090,000: 4,180,000.
  // With the year's 120,000: 4,300,000, a fourth is 1,075,000. Less 300,000 is 775,000, times 3 % is 23,250, and 30 % of that 6,975.
  // The year ends with 1,120,000, so 1 January 2027 ends with 1,120,000 − 6,975 = 1,113,025.
  //
  // pefigo: the ends 1,030,000, 1,060,000, 1,090,000 and 1,120,000, each less 300,000: 3,100,000. With 120,000: 3,220,000, a fourth is 805,000,
  // times 0.9 % = 7,245, which leaves 1,112,755.
  for (const way of WAYS) {
    for (const [ways, want] of [
      [PEFI, 1_113_025],
      [PEFIGO, 1_112_755],
    ] as const) {
      const isk = newAccount("isk", withBalance("2026-01-01", u.fixed(1_000_000)), withIsk(0.03, 300_000));
      const paid = newTransfer("", isk.id, 1, "*-*-15", withFixed(u.fixed(10_000)));
      const { reports } = run(way, 4, "2026-01-01", "2027-01-02", "*-*-01", [isk], [paid], 1, ways);
      const on = (date: string) => u.mean(reports.find((r) => r.day === date)!.balances.get(isk.id)!);
      assert.ok(near(on("2026-12-01"), 1_110_000), `${way.name}: ${on("2026-12-01")} on 1 December`);
      assert.ok(near(on("2027-01-01"), want), `${way.name}, ${ways === PEFI ? "pefi" : "pefigo"}: ${on("2027-01-01")} on 1 January, want ${want}`);
    }
  }
});

test("in a forecast of futures that grow: every future is taxed on its own quarters, by days and by leaps alike", () => {
  // 2,000,000 that grows 10 % a year for certain, in futures that are followed. Nothing is paid in, and nothing is tax-free: the rate is 3 %.
  // A day's growth is 1.1^(1/365), so the account holds 2,000,000 × 1.1^(d/365) after d days: at the start of 1 January 2026 (d = 0),
  // 1 April (90), 1 July (181) and 1 October (273).
  const values = [0, 90, 181, 273].map((days) => 2_000_000 * 1.1 ** (days / 365));
  const tax = ((values[0]! + values[1]! + values[2]! + values[3]!) / 4) * 0.03 * 0.3;
  // About 2,000,000, 2,047,555, 2,096,793 and 2,147,780: a fourth of their sum is 2,073,032, and 0.9 % of it 18,657.
  assert.ok(Math.abs(tax - 18_657) < 1, String(tax));
  // The year has 365 days and 1 January 2027 one more day's growth before the tax is taken.
  const want = 2_000_000 * 1.1 ** (366 / 365) - tax;
  for (const speed of ["plain", "daily", "leaps"] as const) {
    // A balance that is a list of futures, all of them 2,000,000.
    const isk = newAccount("isk", withBalance("2026-01-01", u.empirical(new Array(8).fill(2_000_000))), withIsk(0.03, 0));
    isk.growth = { kind: "models", models: [{ kind: "fixed", start: 0, end: null, annualRate: u.fixed(0.1) }] };
    const { reports } = run({ ...WAYS[0]!, speed }, 8, "2026-01-01", "2027-01-02", "*-01-01", [isk], [], 1, PEFI);
    const after = reports.find((r) => r.day === "2027-01-01")!.balances.get(isk.id)!;
    assert.ok(after.kind === "empirical");
    for (const balance of after.samples) assert.ok(Math.abs(balance - want) < 1e-6 * want, `${speed}: ${balance}, want ${want}`);
  }
});

const ids = { isk: "acc-isk-0000001", pay: "transfer-pay-0123456789abcdef012" };

test("a household's forecast takes Skatteverket's tax from an ISK, with the year's stored parameters", () => {
  // The same year as above, as the app stores it: an ISK with 1,000,000 recorded on 1 January 2026, 10,000 a month into it,
  // and yearly parameters from 2026 on of 3 % and 300,000.
  const start = dayOf("2026-01-01");
  const book = bookOfTables({
    account: [row.account(ids.isk, { name: "Funds", is_isk: 1 })],
    account_snapshot: [row.snapshot(ids.isk, start, "fixed(1000000)")],
    transfer_template: [row.transfer(ids.pay, { name: "Saving", to_account_id: ids.isk, amount_fixed: "fixed(10000)", recurrence: "*-*-15", start_date: 0 })],
    swe_yearly_params: [row.yearly("yearly-2026-0123456789abcdef0123", { valid_from: start, schablon_ranta: 0.03, isk_fribelopp: 300000 })],
  });
  const after = (ways?: Ways) => {
    const h = household(book, givenOf({ today: dayOf("2026-01-10"), tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways }));
    const prepared = prepareForecast(h, { through: "2027-01-01", interval: "2027-01-01", groupBy: "none", quantiles: [], samples: 8 });
    // The day after the balance, and in pefigo its own. Either way 1 January's balance is the first quarter's.
    assert.equal(prepared.setup.start, ways === PEFIGO ? "2026-01-01" : "2026-01-02");
    const run = runOf(prepared);
    while (!run.done) run.step();
    const series = run.result().series.find((s) => s.id === id(ids.isk))!;
    return series.mean[0]!;
  };
  // 1,120,000 − 6,975, and by pefigo's way 1,120,000 − 7,245.
  assert.ok(near(after(), 1_113_025), String(after()));
  assert.ok(near(after(PEFIGO), 1_112_755), String(after(PEFIGO)));
});

// The first year of a forecast that starts in the middle of it: the quarters
// that began before the forecast are what was recorded.

/** An ISK with these recorded balances, and 10,000 paid in on the 15th of every month. 3 % and 300,000 tax-free. The forecast starts the day after its latest balance. */
function recordedIsk(snapshots: [string, string][]) {
  return bookOfTables({
    account: [row.account(ids.isk, { name: "Funds", is_isk: 1 })],
    account_snapshot: snapshots.map(([date, balance]) => row.snapshot(ids.isk, dayOf(date), balance)),
    transfer_template: [row.transfer(ids.pay, { name: "Saving", to_account_id: ids.isk, amount_fixed: "fixed(10000)", recurrence: "*-*-15", start_date: 0 })],
    swe_yearly_params: [row.yearly("yearly-2025-0123456789abcdef0123", { valid_from: 0, schablon_ranta: 0.03, isk_fribelopp: 300000 })],
  });
}

/** The ISK on 1 January 2027, after the tax on 2026 is taken, and the day the forecast starts on. */
function afterFirstYear(snapshots: [string, string][], ways?: Ways, params: { mode?: "paths" | "redraw"; samples?: number; quantiles?: number[] } = {}) {
  const book = recordedIsk(snapshots);
  const h = household(book, givenOf({ today: dayOf(snapshots.at(-1)![0]) + 3, tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways }));
  const prepared = prepareForecast(h, { through: "2027-01-01", interval: "2027-01-01", groupBy: "none", quantiles: [], samples: 8, ...params });
  const run = runOf(prepared);
  while (!run.done) run.step();
  const series = run.result().series.find((s) => s.id === id(ids.isk))!;
  return { start: prepared.setup.start, mean: series.mean[0]!, quantiles: series.quantiles.map((q) => q[0]!) };
}

test("a forecast from 25 June: the quarters of January and April are the balances recorded as of those days", () => {
  // Recorded: 900,000 on 25 December, 950,000 on 2 January, 1,000,000 on 1 April and 1,100,000 on 25 June, and the forecast starts the day after.
  // At the start of 1 January the latest one is 25 December's: 900,000. 2 January's is a day too late.
  // At the start of 1 April it is that day's own: 1,000,000, which is closer than one from before.
  // 1 July starts with 1,100,000, as nothing is paid in between 25 June and then, and 1 October with 30,000 more: 1,130,000.
  // Paid in from 25 June on: July to December, 60,000. What was paid in before isn't known, and isn't counted.
  // (900,000 + 1,000,000 + 1,100,000 + 1,130,000 + 60,000) / 4 = 1,047,500. Less 300,000 is 747,500, times 3 % is 22,425, and 30 % of that 6,727.50.
  // The year ends with 1,160,000, so 1 January 2027 with 1,153,272.50.
  const snapshots: [string, string][] = [
    ["2025-12-25", "fixed(900000)"],
    ["2026-01-02", "fixed(950000)"],
    ["2026-04-01", "fixed(1000000)"],
    ["2026-06-25", "fixed(1100000)"],
  ];
  const got = afterFirstYear(snapshots);
  assert.equal(got.start, "2026-06-26");
  assert.ok(near(got.mean, 1_153_272.5), String(got.mean));
  // Redrawing as pefigo runs a forecast, by pefi's rule: the same.
  assert.ok(near(afterFirstYear(snapshots, undefined, { mode: "redraw" }).mean, 1_153_272.5));
  // pefigo's way is as it was, and knows nothing of what was recorded before: the ends of June, September and December,
  // 1,100,000, 1,130,000 and 1,160,000, each less 300,000, are 2,490,000. With 60,000: 2,550,000, a fourth is 637,500, times 0.9 % = 5,737.50.
  assert.ok(near(afterFirstYear(snapshots, PEFIGO).mean, 1_160_000 - 5_737.5), String(afterFirstYear(snapshots, PEFIGO).mean));
});

test("a quarter that began before the first recorded balance counts 0", () => {
  // Recorded: 1,000,000 on 10 February and 1,100,000 on 25 June. Nothing on or before 1 January.
  // (0 + 1,000,000 + 1,100,000 + 1,130,000 + 60,000) / 4 = 822,500. Less 300,000 is 522,500, times 0.9 % = 4,702.50. 1,160,000 − 4,702.50 = 1,155,297.50.
  const got = afterFirstYear([
    ["2026-02-10", "fixed(1000000)"],
    ["2026-06-25", "fixed(1100000)"],
  ]);
  assert.ok(near(got.mean, 1_155_297.5), String(got.mean));
});

test("a balance of exactly 1 July: that quarter is that balance, and the two before it are what was recorded", () => {
  // Recorded: 900,000 on 25 December, 1,000,000 on 25 March and 1,100,000 on 1 July. The same sum as from 25 June: 6,727.50 of tax.
  const got = afterFirstYear([
    ["2025-12-25", "fixed(900000)"],
    ["2026-03-25", "fixed(1000000)"],
    ["2026-07-01", "fixed(1100000)"],
  ]);
  assert.equal(got.start, "2026-07-02");
  assert.ok(near(got.mean, 1_153_272.5), String(got.mean));
});

test("a recorded balance that isn't one number counts as the Starting Balance does: one number in each future", () => {
  // 25 December's balance is anywhere between 800,000 and 1,000,000, 900,000 in the middle. The tax is 0.9 % of a fourth of it and of the rest:
  // 6,727.50 in the middle, and 0.9 % × 100,000 / 4 = 225 less or more at the ends. A tenth of the futures are below 6,727.50 − 0.8 × 225 = 6,547.50,
  // and a tenth above 6,907.50, so the balance's bounds are 1,160,000 less those: 1,153,092.50 and 1,153,452.50.
  const got = afterFirstYear(
    [
      ["2025-12-25", "uniform(800000,1000000)"],
      ["2026-03-25", "fixed(1000000)"],
      ["2026-06-25", "fixed(1100000)"],
    ],
    undefined,
    { samples: 4096, quantiles: [0.1, 0.9] },
  );
  assert.ok(Math.abs(got.mean - 1_153_272.5) < 8, String(got.mean));
  assert.ok(Math.abs(got.quantiles[0]! - 1_153_092.5) < 15 && Math.abs(got.quantiles[1]! - 1_153_452.5) < 15, String(got.quantiles));
});

test("one recorded balance that stands for several quarters and for the start is one number in a future", () => {
  // An ISK last recorded in December 2025, somewhere between 900,000 and 1,100,000, in a forecast that starts on 25 June 2026.
  // That balance is the start of January, of April and of the forecast, and with nothing paid in and no growth of July and October too:
  // in every future the tax is 3 % × 30 % of the very number it started with, and 99.1 % of it is left. Nothing is tax-free.
  const start = dayOf("2026-06-25");
  const recorded = u.uniform(900_000, 1_100_000);
  const isk = newAccount("isk", withBalance(start, recorded));
  isk.tax = { kind: "isk", params: [{ from: 0, schablonRanta: 0.03, fribelopp: 0 }], quarterStarts: [1, 4].map((month) => ({ day: dayOf(`2026-0${month}-01`), balance: recorded })) };
  const { reports } = run(WAYS[0]!, 64, "2026-06-25", "2027-01-02", "*-*-*", [isk], [], 3, PEFI);
  const first = reports[0]!.balances.get(isk.id)!;
  const after = reports.at(-1)!.balances.get(isk.id)!;
  assert.equal(reports.at(-1)!.day, "2027-01-01");
  assert.ok(first.kind === "empirical" && after.kind === "empirical");
  first.samples.forEach((began, i) => {
    assert.ok(began >= 900_000 && began < 1_100_000);
    assert.ok(near(after.samples[i]!, began * 0.991), `future ${i}: ${began} became ${after.samples[i]}`);
  });
  assert.ok(new Set(first.samples).size > 60);
  // pefigo's way doesn't look at them: the ends of June, September and December, three fourths of the same tax. 1 − 0.009 × 3 / 4 = 0.99325.
  const go = run(WAYS[0]!, 64, "2026-06-25", "2027-01-02", "*-*-*", [isk], [], 3, PEFIGO).reports;
  const [goFirst, goAfter] = [go[0]!.balances.get(isk.id)!, go.at(-1)!.balances.get(isk.id)!];
  assert.ok(goFirst.kind === "empirical" && goAfter.kind === "empirical");
  goFirst.samples.forEach((began, i) => assert.ok(near(goAfter.samples[i]!, began * 0.99325), `future ${i}`));
});

test("the model takes earlier quarters only of the first year, and only those before its first day", () => {
  const config = u.goConfig(1, 1);
  const taxOf = (earlier: [string, number][]) => {
    const tax = new IskTax(() => ({ schablonRanta: 0.03, fribelopp: 0 }), PEFI);
    tax.open(dayOf("2026-06-25"), u.fixed(400_000), earlier.map(([date, balance]) => ({ day: dayOf(date), balance: u.fixed(balance) })));
    let answered: number | undefined;
    for (let day = dayOf("2026-06-25"); day <= dayOf("2027-01-01"); day++) {
      const got = tax.apply(config, day, u.fixed(400_000), u.fixed(0));
      if (got !== undefined) answered = u.mean(got);
    }
    return answered!;
  };
  // 400,000 at the start of July and October alone: 800,000 / 4 × 0.9 % = 1,800.
  assert.ok(near(taxOf([]), 1800));
  // With 100,000 at the start of January and 200,000 of April: 1,100,000 / 4 × 0.9 % = 2,475.
  assert.ok(near(taxOf([["2026-01-01", 100_000], ["2026-04-01", 200_000]]), 2475));
  // Last year's October, a day that starts no quarter, and quarters that haven't begun are not taken.
  assert.ok(near(taxOf([["2025-10-01", 900_000], ["2026-03-01", 900_000], ["2026-07-01", 900_000], ["2026-10-01", 900_000]]), 1800));
  // pefigo's way takes none: the ends of June, September and December, 1,200,000 / 4 × 0.9 % = 2,700.
  const go = new IskTax(() => ({ schablonRanta: 0.03, fribelopp: 0 }), PEFIGO);
  go.open(dayOf("2026-06-25"), u.fixed(400_000), [{ day: dayOf("2026-01-01"), balance: u.fixed(100_000) }]);
  let answered = 0;
  for (let day = dayOf("2026-06-25"); day <= dayOf("2027-01-01"); day++) answered += u.mean(go.apply(config, day, u.fixed(400_000), u.fixed(0)) ?? u.fixed(0));
  assert.ok(near(answered, 2700), String(answered));
});
