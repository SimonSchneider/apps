// The Tax Table of a tax rate that ends in ,50. pefigo has the table above
// it. Skatteverket says "Avrunda skattesatsen till heltal", with the examples
// "32:50 = tabell 32" and "32:51 = tabell 33": a half goes down, which is how
// pefi counts. The rule itself is shared with Parplan (platform/swe).
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { PEFI, PEFIGO, givenOf, household, salaries } from "../src/calc/plans/index.ts";
import { taxTableNumber } from "../src/calc/tax.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { type TaxAnswers, rateKey, tableKey, taxDataFrom } from "../src/tax/answers.ts";
import { ECONOMY } from "./calc-cases-read.ts";
import { file, row } from "./made.ts";

/** A row of Skatteverket's rates with this total, with and without the church's fee. */
const rates = (inkl: string, exkl: string) => ({ "summa, inkl. kyrkoavgift": inkl, "summa, exkl. kyrkoavgift": exkl });
/** The table of someone who isn't a member of the church, as pefi counts and as pefigo does. */
const pefi = (rate: string) => taxTableNumber(rates("0", rate), false, false);
const pefigo = (rate: string) => taxTableNumber(rates("0", rate), false);

test("a rate that ends in ,50 has the table below it, and anything above the half the one above", () => {
  assert.deepEqual(["31.49", "31.50", "31.51", "32.00"].map(pefi), [31, 31, 32, 32]);
  // Skatteverket's own examples.
  assert.deepEqual(["32.50", "32.51"].map(pefi), [32, 33]);
  // As Skatteverket writes them: with a comma or a point, and without the zeros at the end.
  assert.deepEqual(["31,5", "31.5", "31,50", "32", "30,5", "29,50"].map(pefi), [31, 31, 31, 32, 30, 29]);
  // A rate with the burial fee has three decimals: a thousandth over the half is over it.
  assert.deepEqual(["31.499", "31.500", "31.501", "32.499", "32.983"].map(pefi), [31, 31, 32, 32, 33]);
  // With the church's fee it is the other sum that counts.
  assert.equal(taxTableNumber(rates("32,50", "31,45"), true, false), 32);
  assert.equal(taxTableNumber(rates("32,50", "31,45"), false, false), 31);
});

test("pefigo's way is still there for whoever asks for it: a half goes up", () => {
  assert.deepEqual(["31.49", "31.50", "31.51", "32.00", "32.50"].map(pefigo), [31, 32, 32, 32, 33]);
  // Only the half differs.
  for (const rate of ["29.273", "30.67", "31.4999", "31.003", "32,25", "34.693"]) assert.equal(pefi(rate), pefigo(rate), rate);
});

const HOME = { kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING" };
/** A kommun whose rate is 31,50 without the church's fee, and tables 31 and 32 that take 31 % and 32 % of everything. */
const answers: TaxAnswers = {
  rates: { [rateKey(HOME, 2026)]: rates("32.50", "31.50") },
  tables: Object.fromEntries([31, 32].map((n) => [tableKey(n, 2026), [{ "antal dgr": "30%", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "", "kolumn 1": `${n}`, "kolumn 5": `${n}` }]])),
};

test("the tax data of the device has the table that pefi counts by, unless it is asked pefigo's way", () => {
  const home = { ...HOME, churchMember: false };
  assert.equal(PEFI.halfRateRoundsUp, false);
  assert.equal(taxDataFrom(answers).tableNumber(home, 2026), 31);
  assert.equal(taxDataFrom(answers, PEFI).tableNumber(home, 2026), 31);
  assert.equal(taxDataFrom(answers, PEFIGO).tableNumber(home, 2026), 32);
  // A member of the church pays 32,50: table 32 here, and 33 in pefigo.
  assert.equal(taxDataFrom(answers).tableNumber({ ...HOME, churchMember: true }, 2026), 32);
  assert.equal(taxDataFrom(answers, PEFIGO).tableNumber({ ...HOME, churchMember: true }, 2026), 33);
});

test("a Gross Salary in a kommun with 31,50 is taxed by table 31", () => {
  const SALARY = "salary-gross-0123456789abcdef012";
  const book = bookOfExport(convert(file({ salary: [row.salary(SALARY, { name: "Exempel AB", is_gross: true, ...HOME })], salary_amount: [row.salaryAmount("amount-gross-0123456789abcdef012", SALARY)] }), ECONOMY));
  const segment = (ways?: typeof PEFI) => salaries(household(book, givenOf({ today: dayOf("2026-06-15"), tax: answers, rates: {}, ways })))[0]!.segments![0]!;
  // 40 000 a month, and table 31 takes 31 %: 12 400 of tax, 27 600 paid out.
  assert.equal(segment().taxedBy.table, 31);
  assert.equal(segment().breakdown.tax, 12400);
  assert.ok(Math.abs(segment().netSalary - 27600) < 1e-6);
  // In pefigo it is table 32: 12 800 of tax.
  assert.equal(segment(PEFIGO).taxedBy.table, 32);
  assert.equal(segment(PEFIGO).breakdown.tax, 12800);
});
