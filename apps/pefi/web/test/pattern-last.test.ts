// "The last day of the month" in a date pattern: `*-*-last`. It is pefi's own.
// pefigo's patterns have no such part: its validDatePattern takes only *, */n
// and digits, and goslu's Cron compares a part with the day's own text, so it
// would match no day. None of the reference's vectors and cases has one. Every
// date here is from the calendar.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { LAST_DAY, compile, matches, patternError, validPattern } from "../src/calc/pattern.ts";
import { budget, chargedDay, forecastStart, payday, prepareForecast, runOf, settingsError, transferTemplates } from "../src/calc/plans/index.ts";
import { bookOfTables, id, on } from "./money-made.ts";
import { row } from "./made.ts";

/** The days from one date through another that a pattern matches. */
function matched(pattern: string, from: string, through: string): string[] {
  const compiled = compile(pattern);
  const found: string[] = [];
  for (let day = dayOf(from); day <= dayOf(through); day++) {
    assert.equal(matches(pattern, day), compiled(day), `${pattern} on ${dateOf(day)}`);
    if (compiled(day)) found.push(dateOf(day));
  }
  return found;
}

const ENDS_2027 = ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30", "2027-07-31", "2027-08-31", "2027-09-30", "2027-10-31", "2027-11-30", "2027-12-31"];

test("*-*-last is the last day of every month, where *-*-31 skips the shorter ones", () => {
  assert.equal(LAST_DAY, "last");
  assert.deepEqual(matched("*-*-last", "2027-01-01", "2027-12-31"), ENDS_2027);
  // The seven months with 31 days.
  assert.deepEqual(matched("*-*-31", "2027-01-01", "2027-12-31"), ["2027-01-31", "2027-03-31", "2027-05-31", "2027-07-31", "2027-08-31", "2027-10-31", "2027-12-31"]);
});

test("in a leap year February's last day is the 29th, and the 28th isn't", () => {
  assert.deepEqual(matched("*-*-last", "2028-02-01", "2028-03-31"), ["2028-02-29", "2028-03-31"]);
  // 2000 is a leap year and 2100 isn't.
  assert.deepEqual(matched("*-02-last", "2000-01-01", "2000-12-31"), ["2000-02-29"]);
  assert.deepEqual(matched("*-02-last", "2100-01-01", "2100-12-31"), ["2100-02-28"]);
  assert.deepEqual(matched("*-02-last", "2026-01-01", "2029-12-31"), ["2026-02-28", "2027-02-28", "2028-02-29", "2029-02-28"]);
});

test("the other parts say which months and years, as in every pattern", () => {
  assert.deepEqual(matched("*-12-last", "2026-01-01", "2028-12-31"), ["2026-12-31", "2027-12-31", "2028-12-31"]);
  assert.deepEqual(matched("*-4-last", "2027-01-01", "2027-12-31"), ["2027-04-30"]);
  // Every third month: March, June, September and December.
  assert.deepEqual(matched("*-*/3-last", "2027-01-01", "2027-12-31"), ["2027-03-31", "2027-06-30", "2027-09-30", "2027-12-31"]);
  // One month of one year.
  assert.deepEqual(matched("2027-02-last", "2026-01-01", "2029-12-31"), ["2027-02-28"]);
  // The years that two divides.
  assert.deepEqual(matched("*/2-06-last", "2026-01-01", "2029-12-31"), ["2026-06-30", "2028-06-30"]);
});

test("last is a day, and only that word", () => {
  for (const pattern of ["*-*-last", "*-12-last", "*-*/3-last", "2027-02-last", "*/2-*-last"]) {
    assert.equal(validPattern(pattern), true, pattern);
    assert.equal(patternError("recurrence", pattern), undefined, pattern);
  }
  for (const pattern of ["*-last-01", "last-*-*", "last-last-last", "*-*-Last", "*-*-LAST", "*-*-last ", "*-*-*/last", "*-*-lastday", "*-*-", "*-*-first"]) {
    assert.equal(validPattern(pattern), false, pattern);
    assert.match(patternError("recurrence", pattern)!, /is not a date pattern/, pattern);
  }
  // What isn't the word matches no day, as any other text in a part.
  assert.deepEqual(matched("*-*-Last", "2027-01-01", "2027-12-31"), []);
  assert.deepEqual(matched("*-last-01", "2027-01-01", "2027-12-31"), []);
});

const ids = {
  ends: "acc-ends-000001",
  thirtyFirst: "acc-31st-000002",
  saved: "acc-saved-00003",
  rent: "transfer-rent-0123456789abcdef01",
  card: "transfer-card-0123456789abcdef01",
  housing: "category-housing-0123456789abcde",
  bills: "bills-home-0123456789abcdef01234",
  power: "bill-power-0123456789abcdef01234",
  powerAmount: "amount-power-0123456789abcdef012",
};

/**
 * Two accounts with 100,000 each on 1 January 2027. 1,000 leaves the first on
 * the last day of every month, and 1,000 the second on every 31st. A third
 * has 10,000 and its Bills, 300 a month, leave it on the last day too.
 */
function monthEnds() {
  const start = dayOf("2027-01-01");
  return bookOfTables({
    transfer_template_category: [row.category(ids.housing, { name: "Housing" })],
    account: [row.account(ids.ends, { name: "Ends" }), row.account(ids.thirtyFirst, { name: "Thirty-first" }), row.account(ids.saved, { name: "Saved" })],
    account_snapshot: [row.snapshot(ids.ends, start, "fixed(100000)"), row.snapshot(ids.thirtyFirst, start, "fixed(100000)"), row.snapshot(ids.saved, start, "fixed(10000)")],
    transfer_template: [
      row.transfer(ids.rent, { name: "Rent", from_account_id: ids.ends, amount_fixed: "fixed(1000)", recurrence: "*-*-last", start_date: 0, budget_category_id: ids.housing, created_at: 1767182400 }),
      row.transfer(ids.card, { name: "Card", from_account_id: ids.thirtyFirst, amount_fixed: "fixed(1000)", recurrence: "*-*-31", start_date: 0, created_at: 1767182401 }),
    ],
    bill_account: [row.billAccount(ids.bills, { name: "Home", from_account_id: ids.saved, recurrence: "*-*-last" })],
    bill: [row.bill(ids.power, ids.bills, { name: "Power", budget_category_id: ids.housing })],
    bill_amount: [row.billAmount(ids.powerAmount, ids.power, { amount: "fixed(300)", start_date: 0 })],
  });
}

test("a forecast charges the last day of every month, a leap year's 29 February too, and reports on such days", () => {
  const h = on(monthEnds(), dayOf("2027-01-10"));
  const prepared = prepareForecast(h, { through: "2028-02-29", interval: "*-*-last", groupBy: "none", quantiles: [], samples: 4 });
  const run = runOf(prepared);
  while (!run.done) run.step();
  const result = run.result();
  assert.deepEqual(result.days.map(dateOf), [...ENDS_2027, "2028-01-31", "2028-02-29"]);
  const mean = (account: string) => [...result.series.find((s) => s.id === id(account))!.mean];
  // 1,000 less at the end of each of the fourteen months.
  assert.deepEqual(mean(ids.ends), [99000, 98000, 97000, 96000, 95000, 94000, 93000, 92000, 91000, 90000, 89000, 88000, 87000, 86000]);
  // On the 31st: not in February, April, June, September and November.
  assert.deepEqual(mean(ids.thirtyFirst), [99000, 99000, 98000, 98000, 97000, 97000, 96000, 95000, 95000, 94000, 94000, 93000, 92000, 92000]);
  // The Bills of a Bill account on the last day: 300 less each month.
  assert.deepEqual(mean(ids.saved), [9700, 9400, 9100, 8800, 8500, 8200, 7900, 7600, 7300, 7000, 6700, 6400, 6100, 5800]);
});

test("Payday has the transfer on the month's last day, and the day before and after it none", () => {
  const h = on(monthEnds(), dayOf("2027-01-10"));
  const names = (date: string) => payday(h, dayOf(date)).transfers.map((t) => t.name);
  assert.deepEqual(names("2027-02-28"), ["Power", "Rent"]);
  assert.deepEqual(names("2027-02-27"), []);
  assert.deepEqual(names("2027-03-01"), []);
  assert.deepEqual(names("2027-03-31"), ["Card", "Power", "Rent"]);
  assert.deepEqual(names("2028-02-28"), []);
  assert.deepEqual(names("2028-02-29"), ["Power", "Rent"]);
  // The next day with something to pay, after the end of January and before the end of April.
  assert.equal(dateOf(chargedDay(h, dayOf("2027-01-31"))!), "2027-02-28");
  assert.equal(dateOf(chargedDay(h, dayOf("2027-04-30"), -1)!), "2027-03-31");
});

test("the list of Transfer Templates and the budget count it as one a month", () => {
  const h = on(monthEnds(), dayOf("2027-01-10"));
  const templates = transferTemplates(h);
  assert.equal(templates.unavailable.length, 0);
  const rent = templates.rows.find((r) => r.id === id(ids.rent))!;
  assert.equal(rent.amount, 1000);
  assert.equal(rent.state, "active");
  // Rent 1,000 and Power 300 are Housing's.
  const housing = budget(h).categories.find((c) => c.name === "Housing")!;
  assert.deepEqual(housing.items.map((i) => [i.name, i.amount]).sort(), [
    ["Power", 300],
    ["Rent", 1000],
  ]);
  assert.equal(housing.total, 1300);
});

test("growth is paid out on the last day, a forecast may start on one, and the settings take it", () => {
  // 120,000 that grows by 5 % a year, paid out to another account on the last day of each month.
  const start = dayOf("2027-02-10");
  const book = bookOfTables({
    account: [row.account(ids.saved, { name: "Saved", cash_flow_frequency: "*-*-last", cash_flow_destination_id: ids.ends }), row.account(ids.ends, { name: "Paid to" })],
    account_snapshot: [row.snapshot(ids.saved, start, "fixed(120000)"), row.snapshot(ids.ends, start, "fixed(0)")],
    growth_model: [row.growth("growth-saved-0123456789abcdef012", ids.saved, { start_date: 0 })],
    app_setting: [row.setting("forecast_start_days", "*-*-last"), row.setting("forecast_snapshot_interval", "*-*/3-last")],
  });
  const h = on(book, dayOf("2027-02-12"));
  assert.equal(settingsError(h.settings), undefined);
  assert.deepEqual([h.settings.startDays, h.settings.interval], ["*-*-last", "*-*/3-last"]);
  // The first last day on or after the latest balance, 10 February.
  assert.equal(forecastStart(h), "2027-02-28");
  const prepared = prepareForecast(h, { through: "2027-04-30", interval: "*-*-*", groupBy: "none", quantiles: [], samples: 4 });
  const run = runOf(prepared);
  while (!run.done) run.step();
  const result = run.result();
  const paid = result.series.find((s) => s.id === id(ids.ends))!.mean;
  const saved = result.series.find((s) => s.id === id(ids.saved))!.mean;
  // What was paid to changes only on 28 February (the first day's growth), 31 March and 30 April, and the account itself stays at 120,000.
  const changed = result.days.filter((_, i) => i === 0 || paid[i] !== paid[i - 1]).map(dateOf);
  assert.deepEqual(changed, ["2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.ok([...saved].every((balance) => balance === 120000));
  // March pays its 31 days of growth, and growth that isn't paid yet grows too: 120,000 × (1.05^(31/365) − 1) = 498.29.
  const march = paid[result.days.findIndex((d) => dateOf(d) === "2027-03-31")]! - paid[0]!;
  assert.ok(Math.abs(march - 498.29) < 0.005, String(march));
});
