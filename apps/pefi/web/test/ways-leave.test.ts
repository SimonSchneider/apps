// A month of full parental leave is taxed, where pefigo pays the
// föräldrapenning out as it is: by column 5 of the Salary's Tax Table, which
// is Skatteverket's column for benefits without jobbskatteavdrag. Every number
// here is worked out by hand, from a made-up table.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Day, dayOf } from "../src/calc/day.ts";
import { fullLeaveBreakdown } from "../src/calc/leave.ts";
import { type Ways, PEFI, PEFIGO, budget, givenOf, household, payday, ratesOf, salaries, startForecast, transferTemplates } from "../src/calc/plans/index.ts";
import { taxLookup, taxRowsFromSkatteverket, taxTableFor } from "../src/calc/tax.ts";
import type { Book } from "../src/model/book.ts";
import { importedId } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { type TaxAnswers, rateKey, tableKey, taxDataFrom } from "../src/tax/answers.ts";
import { ECONOMY } from "./calc-cases-read.ts";
import { file, row } from "./made.ts";

const id = (old: string): string => importedId(ECONOMY, old)!;
const near = (actual: number | null | undefined, expected: number, what = "") => {
  assert.ok(actual !== null && actual !== undefined && Math.abs(actual - expected) < 1e-6, `${what}: ${actual} is not ${expected}`);
};

/**
 * A made-up table 30. Column 1, for a salary: 2 000 kr up to 20 000 a month,
 * 6 000 kr up to 35 000, and 25 % of everything above. Column 5, for
 * föräldrapenning: 2 500 kr, 7 000 kr and 30 %.
 */
const ROWS = [
  { "antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "20000", "kolumn 1": "2000", "kolumn 5": "2500" },
  { "antal dgr": "30B", "inkomst fr.o.m.": "20001", "inkomst t.o.m.": "35000", "kolumn 1": "6000", "kolumn 5": "7000" },
  { "antal dgr": "30%", "inkomst fr.o.m.": "35001", "inkomst t.o.m.": "", "kolumn 1": "25", "kolumn 5": "30" },
];
/** The same as a device kept it before föräldrapenning was taxed: with column 1 only. */
const OLD_ROWS = ROWS.map(({ "kolumn 5": _, ...rest }) => rest);

const HOME = { kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING" };
const answers = (rows: Record<string, string>[]): TaxAnswers => ({
  rates: { [rateKey(HOME, 2026)]: { "summa, inkl. kyrkoavgift": "31.2", "summa, exkl. kyrkoavgift": "30.2" } },
  tables: { [tableKey(30, 2026)]: rows },
});

const TODAY = dayOf("2026-06-15");
const SALARY = "salary-gross-0123456789abcdef012";
const CHECKING = "acc-checking-01";
const FUN = "category-fun-0123456789abcdef012";

/**
 * A Gross Salary of 40 000 kr a month from 2026, paid on the 25th, on full
 * parental leave from June through August 2026 with föräldrapenning at
 * sjukpenningnivå for so many days a week. The prisbasbelopp is 57 300 kr.
 */
function book(daysPerWeek: number, gross = 40000): Book {
  return bookOfExport(
    convert(
      file({
        account: [row.account(CHECKING, { name: "Checking" })],
        account_snapshot: [row.snapshot(CHECKING, dayOf("2026-06-01"), "fixed(10000)")],
        transfer_template_category: [row.category(FUN, { name: "Fun" })],
        salary: [row.salary(SALARY, { name: "Exempel AB", is_gross: true, to_account_id: CHECKING, budget_category_id: FUN, ...HOME })],
        salary_amount: [row.salaryAmount("amount-gross-0123456789abcdef012", SALARY, { amount: `fixed(${gross})`, start_date: dayOf("2026-01-01") })],
        full_parental_leave: [row.fullLeave("full-gross-0123456789abcdef01234", SALARY, { start_date: dayOf("2026-06-01"), end_date: dayOf("2026-09-01"), sjuk_days_per_week: daysPerWeek })],
        swe_yearly_params: [row.yearly("yearly-2025-0123456789abcdef0123")],
      }),
      ECONOMY,
    ),
  );
}

const on = (b: Book, tax: TaxAnswers, ways?: Ways, today: Day = TODAY) => household(b, givenOf({ today, tax, rates: ratesOf(b), ways }));
/** What a Household's calculations asked of Skatteverket's data that the answers didn't have. */
const missing = (h: ReturnType<typeof on>) => (h.given as ReturnType<typeof givenOf>).tax.missing;

test("the föräldrapenning of a month is taxed by the lookup it is given, and paid out as it is without one", () => {
  const column5 = taxLookup(taxRowsFromSkatteverket(ROWS, 5));
  // 40 000 a month is 480 000 a year. The SGI is 97 % of it, 465 600, which is under 10 prisbasbelopp (573 000).
  // Seven days a week at 80 % of the SGI: 465 600 × 0,8 = 372 480 a year, 31 040 a month.
  // 31 040 is in the row up to 35 000: 7 000 kr of tax. 31 040 − 7 000 = 24 040.
  const taxed = fullLeaveBreakdown(40000, 7, 57300, column5);
  near(taxed.fkSjukCompensation, 31040);
  assert.equal(taxed.tax, 7000);
  near(taxed.netMonthly, 24040);
  assert.deepEqual([taxed.grossMonthly, taxed.adjustedGross, taxed.isFullParentalLeave], [40000, 0, true]);

  // Five days a week: 5/7 of 31 040 = 22 171,428571…, in the same row. 22 171,428571 − 7 000 = 15 171,428571.
  const five = fullLeaveBreakdown(40000, 5, 57300, column5);
  near(five.fkSjukCompensation, 22171.428571428572);
  assert.equal(five.tax, 7000);
  near(five.netMonthly, 15171.428571428572);

  // 60 000 a month: 97 % of 720 000 is 698 400, so the SGI is 10 prisbasbelopp, 573 000. × 0,8 = 458 400 a year, 38 200 a month.
  // That is above 35 000, where column 5 takes 30 %: 11 460. 38 200 − 11 460 = 26 740.
  const capped = fullLeaveBreakdown(60000, 7, 57300, column5);
  near(capped.fkSjukCompensation, 38200);
  near(capped.tax, 11460);
  near(capped.netMonthly, 26740);

  // pefigo's way: no tax.
  const untaxed = fullLeaveBreakdown(40000, 7, 57300);
  assert.equal(untaxed.tax, 0);
  near(untaxed.netMonthly, 31040);
});

test("a Salary's months of full parental leave are taxed by column 5 of its table, and its other months by column 1", () => {
  const [before, leave, after] = salaries(on(book(7), answers(ROWS)))[0]!.segments!;
  assert.deepEqual([before!.start, leave!.start, after!.start, after!.end], ["2026-01-01", "2026-06-01", "2026-09-01", null]);
  // A month of salary: 40 000 is above 35 000, where column 1 takes 25 %: 10 000. 40 000 − 10 000 = 30 000.
  for (const month of [before!, after!]) {
    assert.equal(month.breakdown.tax, 10000);
    near(month.netSalary, 30000);
  }
  // A month of leave: 31 040 of föräldrapenning, 7 000 of tax by column 5, 24 040 paid out.
  assert.equal(leave!.breakdown.isFullParentalLeave, true);
  near(leave!.breakdown.fkSjukCompensation, 31040);
  assert.equal(leave!.breakdown.tax, 7000);
  near(leave!.breakdown.netMonthly, 24040);
  near(leave!.netSalary, 24040);
  // The same table and year as the months around it.
  assert.deepEqual(leave!.taxedBy, before!.taxedBy);
  assert.deepEqual(leave!.taxedBy, { table: 30, year: 2026, insteadOf: undefined, later: false });
});

test("counted as pefigo does, the föräldrapenning is paid out as it is, and column 5 isn't asked for", () => {
  const h = on(book(7), answers(OLD_ROWS), PEFIGO);
  const leave = salaries(h)[0]!.segments![1]!;
  assert.equal(leave.breakdown.tax, 0);
  near(leave.netSalary, 31040);
  assert.deepEqual(missing(h), []);
  assert.equal(PEFI.fullLeaveUntaxed, false);
});

test("a table that the device kept without column 5 taxes the salary, and the leave says that the column is missing", () => {
  const data = taxDataFrom(answers(OLD_ROWS));
  const home = { ...HOME, churchMember: false };
  const table = taxTableFor(home, 2026, 2026, data);
  // The salary's column is there.
  assert.equal(table.lookup(40000), 10000);
  assert.deepEqual(data.missing, []);
  // The column for föräldrapenning isn't: it is no tax of 0, but a question to Skatteverket.
  assert.throws(() => table.benefit(), /kolumn 5 of tax table 30 of 2026, which föräldrapenning is taxed by, isn't on this device yet/);
  assert.deepEqual(data.missing, [{ table: 30, year: 2026, column: 5 }]);

  // So the Salary has no numbers until the column is here, as while its table is missing, and what it pays is in no schedule.
  const h = on(book(7), answers(OLD_ROWS));
  const shown = salaries(h)[0]!;
  assert.equal(shown.segments, null);
  assert.match(shown.segmentsError!, /kolumn 5 of tax table 30 of 2026.*isn't on this device yet/);
  assert.deepEqual(missing(h), [{ table: 30, year: 2026, column: 5 }]);
  assert.throws(() => budget(h), /isn't on this device yet/);

  // A Salary without a full parental leave needs no column 5.
  const without = bookOfExport(convert(file({ salary: [row.salary(SALARY, { is_gross: true, ...HOME })], salary_amount: [row.salaryAmount("amount-gross-0123456789abcdef012", SALARY)] }), ECONOMY));
  const plain = on(without, answers(OLD_ROWS));
  near(salaries(plain)[0]!.segments![0]!.netSalary, 30000);
  assert.deepEqual(missing(plain), []);
});

test("a table that Skatteverket doesn't have lacks no column", () => {
  const data = taxDataFrom({ rates: {}, tables: { [tableKey(30, 2026)]: [] } });
  assert.deepEqual(data.table(30, 2026, 5), []);
  assert.deepEqual(data.missing, []);
});

test("the Transfer Templates, the budget and Payday have the taxed pay of a month of leave", () => {
  const h = on(book(7), answers(ROWS));
  // Today is in the leave: the Salary's template of now pays 24 040 on the 25th.
  const templates = transferTemplates(h);
  // The three stretches are paid on the same day to the same account, which the list shows as one group.
  const rows = templates.rows.flatMap((r) => [r, ...r.members]);
  const stretch = (n: number) => rows.find((r) => r.id === `salary:${id(SALARY)}:${n}`)!;
  assert.deepEqual([stretch(1).start, stretch(1).end, stretch(1).state], ["2026-06-01", "2026-09-01", "active"]);
  near(stretch(1).amountFixed, 24040);
  near(stretch(1).amount, 24040);
  near(templates.monthlyIncome, 24040);
  // The months before and after it pay 30 000.
  near(stretch(0).amountFixed, 30000);
  near(stretch(2).amountFixed, 30000);

  const mine = budget(h);
  near(mine.grandTotal, 24040);
  assert.deepEqual(mine.categories.map((c) => [c.name, c.items.map((i) => i.name)]), [["Fun", ["Exempel AB"]]]);
  near(mine.categories[0]!.items[0]!.amount, 24040);

  const june = payday(h, dayOf("2026-06-25"));
  assert.deepEqual(june.transfers.map((t) => [t.name, t.to, t.kind]), [["Exempel AB", id(CHECKING), "typed"]]);
  near(june.transfers[0]!.expected, 24040);
  near(payday(h, dayOf("2026-09-25")).transfers[0]!.expected, 30000);
});

test("the forecast in the Web Worker gets column 5 with its plain data, and pays the taxed leave", () => {
  const b = book(7);
  const job = (tax: TaxAnswers) => startForecast({ book: b, given: structuredClone({ today: TODAY, tax, rates: {} }), params: { duration: 120, interval: "*-*-01", groupBy: "total", quantiles: [], samples: 256 } });
  const { run, missing: lacked, setup } = job(answers(ROWS));
  assert.deepEqual(lacked, []);
  assert.equal(setup.start, "2026-06-01");
  while (!run.done) run.step();
  const result = run.result();
  // 10 000 on 1 June. The 25th of June, July and August pay 24 040 each, and the 25th of September 30 000.
  assert.deepEqual(result.days, ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"].map(dayOf));
  const mean = [...result.series[0]!.mean];
  for (const [i, want] of [10000, 34040, 58080, 82120].entries()) near(mean[i], want, `on ${result.days[i]}`);

  // Without the column, it doesn't run on a tax of 0: it fails, and says what to fetch.
  assert.throws(() => job(answers(OLD_ROWS)), /kolumn 5 of tax table 30 of 2026/);
});
