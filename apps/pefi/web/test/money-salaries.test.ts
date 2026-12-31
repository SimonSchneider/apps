// What the Salaries' screens work out besides their components: what the list
// says of each Salary, held against pefigo's recorded answers, the lines of a
// month's statement, what to say while a Tax Table isn't on the device, and
// each check pefigo makes before it saves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Day, dayOf, parts } from "../src/calc/day.ts";
import { type SegmentBreakdown, givenOf, household, ratesOf } from "../src/calc/plans/index.ts";
import { taxTableFor } from "../src/calc/tax.ts";
import type { Book } from "../src/model/book.ts";
import { importedId } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { DEFAULT_SALARY_RECURRENCE, endError, grossError, leaveError, nameError, recurrenceError, startError } from "../src/screens/money/salaries/checks.ts";
import { daysOf } from "../src/screens/money/salaries/days.ts";
import { salaryList } from "../src/screens/money/salaries/list.ts";
import { added, netStatement, statementOf } from "../src/screens/money/salaries/statement.ts";
import { type TaxDevice, taxedBySaid } from "../src/screens/money/salaries/tax.ts";
import { type TaxAnswers, rateKey, tableKey } from "../src/tax/answers.ts";
import { ECONOMY, bookOf, cases, givenOf as givenOfCase, pefiId } from "./calc-cases-read.ts";
import { file, row } from "./made.ts";

const id = (old: string): string => importedId(ECONOMY, old)!;
const none: TaxAnswers = { rates: {}, tables: {} };
const TODAY = dayOf("2026-06-15");

/** The Household of a Book on a day with what the device has of Skatteverket's, as the screens get one. */
const on = (book: Book, tax: TaxAnswers = none, today: Day = TODAY) => household(book, givenOf({ today, tax, rates: ratesOf(book) }));
const device = (answers: TaxAnswers, failed = false): TaxDevice => ({ answers, failed });
const made = (tables: Parameters<typeof file>[0]) => bookOfExport(convert(file(tables), ECONOMY));

const near = (actual: number | null | undefined, expected: number, what: string) => {
  assert.ok(actual !== null && actual !== undefined && Math.abs(actual - expected) < 1e-6, `${what}: ${actual} is not ${expected}`);
};

test("the list has pefigo's numbers for every Salary, in every reference case", (t) => {
  let [count, salaries, gross] = [0, 0, 0];
  for (const c of cases()) {
    if (!c.expect?.["salaries"]) continue;
    const book = bookOf(c);
    const lines = salaryList(household(book, givenOfCase(c, book)), device(none));
    const expected = c.expect["salaries"] as { id: string; name: string; in_baseline: boolean; is_gross: boolean; current_amount: number; segments: { breakdown: Record<string, number | boolean> }[] | null; segments_error?: string; current_segment: number | null }[];
    assert.deepEqual(
      lines.map((line) => line.salary.id),
      expected.map((e) => pefiId(e.id)),
      c.name,
    );
    count++;
    for (const [i, e] of expected.entries()) {
      const { pays, shown } = lines[i]!;
      const what = `${c.name}, ${e.name}`;
      salaries++;
      assert.equal(shown.inBaseline, e.in_baseline, what);
      if (!e.is_gross) {
        near(pays.net, e.current_amount, what);
        assert.deepEqual([pays.gross, pays.tax, pays.pension], [undefined, undefined, undefined], what);
        continue;
      }
      gross++;
      const b = e.current_segment === null ? undefined : e.segments?.[e.current_segment]?.breakdown;
      if (!b) {
        assert.deepEqual(pays, { gross: undefined, leavePay: undefined, tax: undefined, net: undefined, pension: undefined, onLeave: false }, what);
        continue;
      }
      near(pays.gross, b["gross_monthly"] as number, `${what}, gross`);
      near(pays.net, b["net_monthly"] as number, `${what}, net`);
      // pefigo takes no tax off a month of full parental leave: its tax is 0 there.
      near(pays.tax, b["tax"] as number, `${what}, tax`);
      if (b["is_full_parental_leave"]) near(pays.leavePay, b["fk_sjuk_compensation"] as number, `${what}, föräldrapenning`);
      else assert.equal(pays.leavePay, undefined, what);
      if (b["pension_contribution"] === null || b["pension_contribution"] === undefined) assert.equal(pays.pension ?? null, null, what);
      else near(pays.pension, b["pension_contribution"] as number, `${what}, pension`);
      assert.equal(pays.onLeave, b["is_full_parental_leave"], what);
    }
  }
  t.diagnostic(`${count} cases, ${salaries} Salaries, ${gross} of them gross`);
  assert.ok(count > 0 && gross > 0);
});

test("a statement adds up to what is paid out, for every segment of every reference case", (t) => {
  let [segments, leaves, changed] = [0, 0, 0];
  for (const c of cases()) {
    if (!c.expect?.["salaries"]) continue;
    const book = bookOf(c);
    for (const line of salaryList(household(book, givenOfCase(c, book)), device(none))) {
      for (const segment of line.shown.segments ?? []) {
        const b = segment.breakdown;
        const lines = statementOf(b);
        const what = `${c.name}, ${line.salary.name} from ${segment.start}`;
        segments++;
        near(added(lines), b.netMonthly, what);
        near(lines.find((l) => l.kind === "paid")!.amount, b.netMonthly, what);
        if (b.isFullParentalLeave) {
          leaves++;
          assert.deepEqual(
            lines.map((l) => l.id),
            ["gross", "fk", "tax", "net", "pension"],
            what,
          );
          continue;
        }
        const sum = lines.findIndex((l) => l.kind === "sum");
        if (sum < 0) continue;
        changed++;
        near(
          lines.slice(0, sum).reduce((total, l) => total + (l.amount ?? 0), 0),
          b.adjustedGross,
          `${what}, before tax`,
        );
      }
    }
  }
  t.diagnostic(`${segments} segments, ${leaves} of full parental leave, ${changed} with time away`);
  assert.ok(segments > 0 && leaves > 0 && changed > 0);
});

const plain: SegmentBreakdown = {
  grossMonthly: 40000,
  vacationSupplement: 0,
  sickPayDeduction: 0,
  vabDeduction: 0,
  partialParentalDeduction: 0,
  adjustedGross: 40000,
  tax: 9000,
  netMonthly: 31000,
  isFullParentalLeave: false,
  fkSjukCompensation: 0,
  pensionContribution: 1800,
};
const shape = (b: SegmentBreakdown) => statementOf(b).map((l) => [l.id, l.kind, l.amount]);

test("a month without time away is the gross, the tax and the net, with the pension beside", () => {
  assert.deepEqual(shape(plain), [
    ["gross", "from", 40000],
    ["tax", "change", -9000],
    ["net", "paid", 31000],
    ["pension", "beside", 1800],
  ]);
  assert.equal(added(statementOf(plain)), 31000);
});

test("each kind of time away is a line of its own, and a sum before the tax", () => {
  // 25 vacation days: 40 000 × 0,8 % × 25 / 12.
  const vacation = 40000 * 0.008 * 25;
  const b: SegmentBreakdown = { ...plain, vacationSupplement: vacation / 12, sickPayDeduction: 500, vabDeduction: 300, partialParentalDeduction: 1200, adjustedGross: 40000 + vacation / 12 - 2000, tax: 8500, netMonthly: 40000 + vacation / 12 - 2000 - 8500 };
  assert.deepEqual(shape(b), [
    ["gross", "from", 40000],
    ["vacation", "change", vacation / 12],
    ["sick", "change", -500],
    ["vab", "change", -300],
    ["parental", "change", -1200],
    ["adjusted", "sum", b.adjustedGross],
    ["tax", "change", -8500],
    ["net", "paid", b.netMonthly],
    ["pension", "beside", 1800],
  ]);
  near(added(statementOf(b)), b.netMonthly, "the lines");
  for (const [field, line] of [
    ["vacationSupplement", "vacation"],
    ["sickPayDeduction", "sick"],
    ["vabDeduction", "vab"],
    ["partialParentalDeduction", "parental"],
  ] as const) {
    const only = statementOf({ ...plain, [field]: 100 }).map((l) => l.id);
    assert.deepEqual(only, ["gross", line, "adjusted", "tax", "net", "pension"], field);
  }
  const labels = Object.fromEntries(statementOf(b).map((l) => [l.id, l.label]));
  assert.deepEqual([labels["vacation"], labels["parental"], labels["adjusted"]], ["Semestertillägg", "Föräldraledighet", "Before tax"]);
});

test("a month of full parental leave is what Försäkringskassan pays, the tax on it and what is left, with the gross beside it", () => {
  // 27 500 of föräldrapenning, 6 100 of tax: 21 400 is paid out.
  const b: SegmentBreakdown = { ...plain, adjustedGross: 0, tax: 6100, netMonthly: 21400, isFullParentalLeave: true, fkSjukCompensation: 27500 };
  assert.deepEqual(shape(b), [
    ["gross", "beside", 40000],
    ["fk", "from", 27500],
    ["tax", "change", -6100],
    ["net", "paid", 21400],
    ["pension", "beside", 1800],
  ]);
  assert.equal(added(statementOf(b)), 21400);
  assert.equal(statementOf(b).find((l) => l.id === "fk")!.label, "Föräldrapenning");
  // The tax line says that it is the tax on föräldrapenning, and which column of which table it is from.
  const tax = (said?: Parameters<typeof statementOf>[1]) => statementOf(b, said).find((l) => l.id === "tax")!.note;
  assert.equal(tax(), "The tax on föräldrapenning: more than on a salary of the same size, as it gives no jobbskatteavdrag.");
  assert.equal(tax({ taxed: { table: 31, year: 2026, insteadOf: undefined, later: false } }), "Table 31 of 2026, column 5. The tax on föräldrapenning: more than on a salary of the same size, as it gives no jobbskatteavdrag.");
  assert.equal(tax({ taxed: { table: 31, year: 2025, insteadOf: 2026, later: false } }), "Table 31 of 2025, column 5. Skatteverket has none for 2026 yet. The tax on föräldrapenning: more than on a salary of the same size, as it gives no jobbskatteavdrag.");
  assert.equal(taxedBySaid({ table: 31, year: 2026, insteadOf: undefined, later: true }, 5), "Table 31 of 2026, column 5: this year’s, until the later ones are out.");
});

test("a pension that can't be worked out is said, not left out, and the statement says where the pension goes", () => {
  const without = statementOf({ ...plain, pensionContribution: null }).at(-1)!;
  assert.equal(without.amount, null);
  assert.match(without.note!, /inkomstbasbelopp/);
  assert.match(statementOf(plain, { pensionTo: "Tjänstepension" }).at(-1)!.note!, /Into Tjänstepension\./);
  assert.match(statementOf(plain).at(-1)!.note!, /Not paid into any account here\./);
});

test("a net Salary is one line: what is typed is what is paid", () => {
  assert.deepEqual(
    netStatement(31000).map((l) => [l.id, l.kind, l.amount]),
    [["net", "paid", 31000]],
  );
});

test("the tax line says which table and year, and why it isn't the segment's own year's", () => {
  const taxed = statementOf(plain, { taxed: { table: 31, year: 2025, insteadOf: 2026, later: false } }).find((l) => l.id === "tax")!;
  assert.equal(taxed.note, "Table 31 of 2025, column 1. Skatteverket has none for 2026 yet.");
  assert.equal(taxedBySaid({ table: 32, year: 2026, insteadOf: undefined, later: false }), "Table 32 of 2026, column 1");
  assert.equal(taxedBySaid({ table: 32, year: 2026, insteadOf: undefined, later: true }), "Table 32 of 2026, column 1: this year’s, until the later ones are out.");
});

test("the reference case's Gross Salary is taxed by table 31 of 2025, as Skatteverket had none for 2026", () => {
  const c = [...cases()].find((each) => each.name === "generated/75")!;
  const book = bookOf(c);
  const h = household(book, givenOfCase(c, book));
  const line = salaryList(h, device(none)).find((l) => l.salary.name === "Konsultarvode")!;
  assert.deepEqual([line.state, line.pays.gross, line.pays.tax, line.pays.net, line.pays.pension], ["active", 46000, 10163, 35837, 2070]);
  const home = { kommun: line.salary.kommun, forsamling: line.salary.forsamling, churchMember: line.salary.church };
  assert.deepEqual(line.segment!.taxedBy, { table: 31, year: 2025, insteadOf: 2026, later: false });
  // An income of a later year is taxed by this year's table, which is 2025's here too.
  assert.deepEqual(taxTableFor(home, 2027, parts(h.today).year, h.given.tax).taxedBy, { table: 31, year: 2025, insteadOf: 2026, later: true });
});

/** Skatteverket's rows for a made-up place, as the device keeps them: a rate that is table 30, and a table that takes 30 % of everything. */
const HOME = { kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING" };
const rate = (year: number) => ({ år: `${year}`, kommun: HOME.kommun, församling: HOME.forsamling, "summa, inkl. kyrkoavgift": "31.2", "summa, exkl. kyrkoavgift": "30.2" });
const table = (year: number) => [{ år: `${year}`, tabellnr: "30", "antal dgr": "30%", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "", "kolumn 1": "30" }];
const answers = (rates: Record<number, "row" | null>, tables: number[]): TaxAnswers => ({
  rates: Object.fromEntries(Object.entries(rates).map(([year, has]) => [rateKey(HOME, Number(year)), has === null ? null : rate(Number(year))])),
  tables: Object.fromEntries(tables.map((year) => [tableKey(30, year), table(year)])),
});

const SALARY = "salary-gross-0123456789abcdef012";
const grossBook = (more: Record<string, unknown> = {}, tables: Parameters<typeof file>[0] = {}) =>
  made({
    salary: [row.salary(SALARY, { name: "Exempel AB", is_gross: true, kommun: HOME.kommun, forsamling: HOME.forsamling, ...more })],
    salary_amount: [row.salaryAmount("amount-gross-0123456789abcdef012", SALARY)],
    ...tables,
  });
const only = (book: Book, tax: TaxAnswers, failed = false) => salaryList(on(book, tax), device(tax, failed))[0]!;

test("with the table on the device, a Gross Salary has its numbers", () => {
  const tax = answers({ 2026: "row" }, [2026]);
  const line = only(grossBook(), tax);
  assert.equal(line.problem, undefined);
  assert.equal(line.provisional, false);
  // 30 % of 40 000.
  assert.deepEqual([line.pays.gross, line.pays.tax, line.pays.net], [40000, 12000, 28000]);
});

test("while the table isn't on the device, it is being fetched, or couldn't be", () => {
  const waiting = only(grossBook(), none);
  assert.deepEqual(waiting.problem, { kind: "fetching" });
  assert.deepEqual(waiting.pays, { gross: undefined, leavePay: undefined, tax: undefined, net: undefined, pension: undefined, onLeave: false });
  assert.deepEqual(only(grossBook(), none, true).problem, { kind: "unreachable" });
  // The rate is here and its table isn't: still the same question to Skatteverket.
  assert.deepEqual(only(grossBook(), answers({ 2026: "row", 2025: "row" }, [])).problem, { kind: "fetching" });
  assert.deepEqual(only(grossBook(), answers({ 2026: "row", 2025: "row" }, []), true).problem, { kind: "unreachable" });
});

test("when Skatteverket has no table for the year or the one before, that is said, with pefigo's reason", () => {
  const line = only(grossBook(), answers({ 2026: null, 2025: null }, []));
  assert.equal(line.problem?.kind, "none");
  assert.match((line.problem as { reason: string }).reason, /no tax rate found for EXEMPELKOMMUN\/EXEMPELFÖRSAMLING\/2025/);
});

test("a year that Skatteverket has nothing for is taxed by the year before, and one that isn't answered yet for the time being", () => {
  const fallen = only(grossBook(), answers({ 2026: null, 2025: "row" }, [2025]));
  assert.equal(fallen.problem, undefined);
  assert.equal(fallen.provisional, false);
  assert.equal(fallen.pays.tax, 12000);
  // 2026 isn't answered yet: the numbers are 2025's until it is.
  const early = only(grossBook(), answers({ 2025: "row" }, [2025]));
  assert.equal(early.problem, undefined);
  assert.equal(early.provisional, true);
});

test("on full parental leave, the list has the föräldrapenning, the tax on it and what is paid out", () => {
  // Today, 15 June 2026, is in a leave with föräldrapenning seven days a week. The prisbasbelopp is 57 300.
  const book = grossBook({}, { full_parental_leave: [row.fullLeave("full-gross-0123456789abcdef01234", SALARY, { start_date: dayOf("2026-06-01"), end_date: dayOf("2026-09-01"), sjuk_days_per_week: 7 })], swe_yearly_params: [row.yearly("yearly-2025-0123456789abcdef0123")] });
  // The table takes 30 % of a salary, and 35 % of föräldrapenning.
  const both = answers({ 2026: "row" }, [2026]);
  const tax: TaxAnswers = { ...both, tables: { [tableKey(30, 2026)]: [{ ...table(2026)[0]!, "kolumn 5": "35" }] } };
  const line = only(book, tax);
  assert.equal(line.problem, undefined);
  // 40 000 a month: 80 % of an SGI of 97 % of 480 000 is 372 480 a year, 31 040 a month. 35 % of it is 10 864, and 20 176 is left.
  assert.equal(line.pays.onLeave, true);
  near(line.pays.gross, 40000, "gross");
  near(line.pays.leavePay, 31040, "föräldrapenning");
  near(line.pays.tax, 10864, "tax");
  near(line.pays.net, 20176, "net");
  const lines = statementOf(line.segment!.breakdown, { taxed: line.segment!.taxedBy });
  near(added(lines), 20176, "the statement");
  assert.match(lines.find((l) => l.id === "tax")!.note!, /^Table 30 of 2026, column 5\. The tax on föräldrapenning/);

  // A table that the device kept with column 1 only is being fetched again for the leave, and says so.
  assert.deepEqual(only(book, both).problem, { kind: "fetching", leave: true });
  assert.deepEqual(only(book, both, true).problem, { kind: "unreachable", leave: true });
  assert.deepEqual(only(book, both).pays.net, undefined);
});

test("a Gross Salary that was imported without where it is taxed says so", () => {
  assert.deepEqual(only(grossBook({ kommun: "", forsamling: "" }), none).problem, { kind: "place" });
  assert.deepEqual(only(grossBook({ forsamling: "" }), none, true).problem, { kind: "place" });
});

test("a Salary is disabled, ended, without an amount, not started or active", () => {
  const salary = (name: string, more: Record<string, unknown> = {}) => row.salary(`salary-${name}`.padEnd(32, "0"), { name, ...more });
  const sid = (name: string) => `salary-${name}`.padEnd(32, "0");
  const amount = (name: string, start: string, more: Record<string, unknown> = {}) => row.salaryAmount(`amount-${name}-${start}`.padEnd(32, "0"), sid(name), { start_date: dayOf(start), ...more });
  const book = made({
    event: [row.event("event-maybe-0001", dayOf("2026-01-01"), { name: "Maybe", planned: false })],
    account: [row.account("acc-checking-01", { name: "Checking" })],
    salary: [salary("active", { to_account_id: "acc-checking-01" }), salary("disabled", { enabled: false }), salary("empty"), salary("ended"), salary("later"), salary("maybe", { event_id: "event-maybe-0001" }), salary("unplanned-amount")],
    salary_amount: [
      amount("active", "2025-01-01"),
      amount("disabled", "2025-01-01"),
      amount("ended", "2025-01-01"),
      amount("later", "2026-06-16"),
      amount("maybe", "1970-01-01", { start_date: 0, event_id: "event-maybe-0001" }),
      amount("unplanned-amount", "1970-01-01", { start_date: 0, event_id: "event-maybe-0001" }),
    ],
    salary_end: [row.salaryEnd("end-ended".padEnd(32, "0"), sid("ended"), dayOf("2026-06-15"))],
  });
  const lines = salaryList(on(book), device(none));
  assert.deepEqual(
    lines.map((l) => [l.salary.name, l.state, l.pays.net, l.shown.inBaseline]),
    [
      ["active", "active", 40000, true],
      ["disabled", "disabled", 40000, true],
      ["empty", "empty", 0, true],
      // An End is the first day nothing is paid: today counts.
      ["ended", "ended", 0, true],
      ["later", "later", 0, true],
      // In an Event that isn't planned, it shows what it would pay.
      ["maybe", "active", 40000, false],
      // Its only amount is in an Event that isn't planned, so the Baseline has none.
      ["unplanned-amount", "empty", 0, true],
    ],
  );
  assert.equal(lines[0]!.account, "Checking");
  assert.equal(lines[1]!.account, undefined);
  assert.equal(lines[5]!.event?.name, "Maybe");
});

test("the days of a part in an Event count from the Event's date", () => {
  const book = made({ event: [row.event("event-move-00001", dayOf("2027-03-01"))] });
  const event = id("event-move-00001");
  assert.deepEqual(daysOf(book, "partialLeave", { event, startOffset: 10, endOffset: 40 }), { start: dayOf("2027-03-11"), end: dayOf("2027-04-10") });
  // Without days of its own it is on the Event's date, and has no end.
  assert.deepEqual(daysOf(book, "salaryAmount", { event, start: "", startOffset: null }), { start: dayOf("2027-03-01"), end: undefined });
  assert.deepEqual(daysOf(book, "salaryEnd", { event: null, date: "2027-05-01", offset: null }), { start: dayOf("2027-05-01"), end: undefined });
  assert.deepEqual(daysOf(book, "billAmount", { event: null, start: "", end: "" }), { start: undefined, end: undefined });
});

test("pefigo's checks of a Salary", () => {
  assert.equal(DEFAULT_SALARY_RECURRENCE, "*-*-25");
  assert.equal(nameError("Exempel AB"), undefined);
  assert.equal(nameError("  "), "It needs a name.");
  assert.equal(recurrenceError("*-*-25"), undefined);
  assert.match(recurrenceError("monthly")!, /Not a date pattern/);
  assert.match(recurrenceError("")!, /Not a date pattern/);
  // In an Event, once is days after the Event's date, and no pattern.
  assert.equal(recurrenceError("", 30), undefined);
  assert.equal(grossError(false, "", ""), undefined);
  assert.equal(grossError(true, "EXEMPELKOMMUN", "EXEMPELFÖRSAMLING"), undefined);
  assert.match(grossError(true, "", "")!, /needs a kommun and a församling/);
  assert.equal(grossError(true, "", "EXEMPELFÖRSAMLING"), "A gross salary needs a kommun.");
  assert.equal(grossError(true, "EXEMPELKOMMUN", ""), "A gross salary needs a församling.");
});

test("pefigo's checks of a Salary's parts", () => {
  const [start, end] = [dayOf("2026-08-01"), dayOf("2026-12-01")];
  assert.equal(startError(start), undefined);
  assert.equal(startError(undefined), "It needs a start date.");
  // pefigo stores no date as 1970-01-01.
  assert.equal(startError(0), "It needs a start date.");
  assert.equal(startError(undefined, "an End Date"), "It needs an End Date.");
  assert.equal(endError({ start, end }), undefined);
  assert.equal(endError({ start, end: undefined }), undefined);
  assert.match(endError({ start, end: start })!, /has to be after the start/);
  assert.deepEqual(leaveError({ start, end }), {});
  assert.deepEqual(leaveError({ start: undefined, end }), { start: "It needs a start date." });
  assert.deepEqual(leaveError({ start, end: undefined }), { end: "It needs an end date: the first day back." });
  assert.match(leaveError({ start, end: start - 1 }).end!, /has to be after the start/);
});
