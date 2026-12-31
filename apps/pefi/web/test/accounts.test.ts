// What the accounts' screens work out, held against pefigo's recorded answers
// where it has them: every account's current balance, Net Worth, and the growth
// model that applies today. And each check pefigo makes before it saves.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type Day, dayOf } from "../src/calc/day.ts";
import { givenOf, household, ratesOf } from "../src/calc/plans/index.ts";
import type { Book } from "../src/model/book.ts";
import { importedId, oldIdOf } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { balanceError, eventError, fractionError, modelError, nameError, payoutError, periodError } from "../src/screens/accounts/checks.ts";
import { currentOf } from "../src/screens/accounts/current.ts";
import { placed, rateOf } from "../src/screens/accounts/growth.ts";
import { historyOf, sparkOf } from "../src/screens/accounts/spark.ts";
import { usesOf } from "../src/screens/accounts/uses.ts";
import { recordedOn } from "../src/screens/balances/recorded.ts";
import { file, row } from "./made.ts";

const ECONOMY = "00000000-0000-4000-8000-000000000001";
const id = (old: string): string => importedId(ECONOMY, old)!;
/** The Household of a Book on a day, as the screens get one. None of this needs Skatteverket's tables. */
const on = (book: Book, today: Day) => household(book, givenOf({ today, tax: { rates: {}, tables: {} }, rates: ratesOf(book) }));
const folder = new URL("../../testdata/reference/cases/", import.meta.url);

interface Case {
  name: string;
  today: string;
  export: unknown;
  expect: {
    accounts: { id: string; current_balance: number | null; current_balance_date: string | null; growth_model_id: string | null; annual_rate: number | null }[];
    net_worth?: { total: number; assets: number; liabilities: number };
    dashboard?: { net_worth?: { total: number; assets: number; liabilities: number } };
  };
}

function* cases(): Generator<Case> {
  for (const name of readdirSync(folder).sort()) {
    if (!name.endsWith(".jsonl")) continue;
    for (const line of readFileSync(new URL(name, folder), "utf8").split("\n")) if (line !== "") yield JSON.parse(line) as Case;
  }
}

test("every account's current balance, Net Worth and growth model today are pefigo's, in every reference case", (t) => {
  let [count, accounts, sums, models] = [0, 0, 0, 0];
  for (const c of cases()) {
    if (!c.expect?.accounts) continue;
    const book = bookOfExport(convert(c.export, ECONOMY));
    const now = currentOf(on(book, dayOf(c.today)));
    assert.equal(now.error, undefined, c.name);
    // In pefigo's order.
    assert.deepEqual(now.accounts.map((a) => oldIdOf(ECONOMY, a.account.id)), c.expect.accounts.map((a) => a.id), c.name);
    for (const [i, expected] of c.expect.accounts.entries()) {
      const mine = now.accounts[i]!;
      assert.equal(mine.balance ?? null, expected.current_balance, `${c.name}: ${expected.id}`);
      assert.equal(mine.date ?? null, expected.current_balance_date, `${c.name}: ${expected.id}`);
      assert.equal(mine.growth ? oldIdOf(ECONOMY, mine.growth.id) : null, expected.growth_model_id, `${c.name}: growth model of ${expected.id}`);
      assert.equal(mine.growth?.rate ?? null, expected.annual_rate, `${c.name}: rate of ${expected.id}`);
      accounts++;
      if (mine.growth) models++;
    }
    const expected = c.expect.net_worth ?? c.expect.dashboard?.net_worth;
    if (expected) {
      assert.deepEqual(now.worth, expected, c.name);
      sums++;
    }
    count++;
  }
  t.diagnostic(`${count} cases: ${accounts} current balances, ${sums} Net Worths and ${models} growth models agree.`);
  assert.deepEqual([count, accounts, sums, models], [476, 879, 476, 218]);
});

test("a balance that can't be read leaves the accounts listed, with the reason", () => {
  const book = bookOfExport(convert(file({ account: [row.account("acc-savings-002")] }), ECONOMY));
  const broken = { ...book, balance: [{ ...({} as (typeof book.balance)[number]), id: "x", account: id("acc-savings-002"), date: "2026-01-25", amount: "about a lot" }] };
  const now = currentOf(on(broken as typeof book, 20500));
  assert.equal(now.accounts.length, 1);
  assert.equal(now.accounts[0]!.balance, undefined);
  assert.notEqual(now.error, undefined);
});

test("a growth model in an Event is at days after the Event's date, and the one that starts last applies", () => {
  const book = bookOfExport(
    convert(
      file({
        event: [row.event("event-move-001", 20600), row.event("event-maybe-01", 20500, { planned: false })],
        account: [row.account("acc-savings-002"), row.account("acc-cabin-00005", { event_id: "event-maybe-01" })],
        growth_model: [
          row.growth("growth-a", "acc-savings-002", { start_date: 20454, end_date: 20700 }),
          row.growth("growth-b", "acc-savings-002", { start_date: 20, end_date: 50, event_id: "event-move-001", annual_growth_rate: "normal(0.07,0.015)" }),
          row.growth("growth-c", "acc-savings-002", { start_date: 0, event_id: "event-maybe-01", annual_growth_rate: "fixed(0.5)" }),
          row.growth("growth-d", "acc-cabin-00005", { start_date: 20454 }),
        ],
      }),
      ECONOMY,
    ),
  );
  const savings = book.account.find((a) => a.id === id("acc-savings-002"))!;
  const days = book.growth.filter((g) => g.account === savings.id).map((g) => placed(book, g)).map((p) => [oldIdOf(ECONOMY, p.growth.id), p.start, p.end]);
  assert.deepEqual(days.sort(), [["growth-a", 20454, 20700], ["growth-b", 20620, 20650], ["growth-c", 20500, null]]);
  const applied = (day: number, account = savings) => oldIdOf(ECONOMY, currentOf(on(book, day)).accounts.find((a) => a.account.id === account.id)?.growth?.id ?? "");
  assert.equal(applied(20453), undefined);
  assert.equal(applied(20454), "growth-a");
  // The one of the Event that isn't planned doesn't count.
  assert.equal(applied(20510), "growth-a");
  assert.equal(applied(20620), "growth-b");
  // An end is the first day it no longer applies.
  assert.equal(applied(20650), "growth-a");
  assert.equal(applied(20700), undefined);
  // An account of an Event that isn't planned has none.
  assert.equal(applied(20500, book.account.find((a) => a.id === id("acc-cabin-00005"))!), undefined);
  assert.deepEqual(rateOf("normal(0.07,0.015)"), { mean: 0.07, uncertain: true });
  assert.deepEqual(rateOf("0.05"), { mean: 0.05, uncertain: false });
  assert.equal(placed(book, book.growth.find((g) => g.id === id("growth-c"))!).start, 20500);
});

test("an account needs a name", () => {
  assert.equal(nameError(""), "It needs a name.");
  assert.equal(nameError("  "), "It needs a name.");
  assert.equal(nameError("Savings"), undefined);
});

test("paying growth out to another account needs the days to pay out on, which are a date pattern", () => {
  assert.equal(payoutError("", null), undefined);
  assert.equal(payoutError("", "acc-1"), "Paying out to another account needs the days to pay out on.");
  assert.equal(payoutError("*-*-25", "acc-1"), undefined);
  assert.equal(payoutError("*-*/3-01", null), undefined);
  for (const none of ["monthly", "*-*", "*-*-*-*", "*-*-a", "*-*/0-1", "*--1"]) assert.match(payoutError(none, null)!, /^Not a date pattern/, none);
});

test("a Startup Share account's tax rate and valuation discount are within 0 and 100 %", () => {
  assert.equal(fractionError("Tax rate", 0), undefined);
  assert.equal(fractionError("Tax rate", 0.15), undefined);
  assert.equal(fractionError("Tax rate", 1), undefined);
  assert.equal(fractionError("Tax rate", 1.5), "Tax rate 150% is not within 0–100%.");
  assert.equal(fractionError("Valuation discount", -0.01), "Valuation discount -1% is not within 0–100%.");
  assert.equal(fractionError("Tax rate", NaN), "Tax rate NaN% is not within 0–100%.");
});

test("a growth model is fixed or lognormal, starts on a day, and ends after it", () => {
  assert.equal(modelError("fixed"), undefined);
  assert.equal(modelError("lognormal"), undefined);
  assert.equal(modelError("linear"), 'Growth model type "linear" is not fixed or lognormal.');
  assert.deepEqual(periodError(20454, null), {});
  assert.deepEqual(periodError(20454, 20455), {});
  assert.deepEqual(periodError(undefined, null), { start: "It needs a start date." });
  // 1970-01-01 is how pefigo stores no date.
  assert.deepEqual(periodError(0, null), { start: "It needs a start date." });
  assert.deepEqual(periodError(20454, 20454), { end: "The end has to be after the start: it is the first day this no longer applies." });
  assert.deepEqual(periodError(20454, 20000), { end: "The end has to be after the start: it is the first day this no longer applies." });
});

test("the Event that something is put in has to exist", () => {
  const known = (event: string) => event === "event-1";
  assert.equal(eventError(null, known), undefined);
  assert.equal(eventError("event-1", known), undefined);
  assert.equal(eventError("event-2", known), "That Event no longer exists.");
});

test("a balance needs an account and a date", () => {
  assert.equal(balanceError("acc-1", 20454), undefined);
  assert.equal(balanceError(null, 20454), "A balance needs an account.");
  assert.equal(balanceError("", 20454), "A balance needs an account.");
  assert.equal(balanceError("acc-1", undefined), "A balance needs a date.");
  assert.equal(balanceError("acc-1", 0), "A balance needs a date.");
});

test("an account's spark line is its last year: what it held when the year began, each balance since, and today", () => {
  const book = bookOfExport(
    convert(
      file({
        account: [row.account("acc-savings-002"), row.account("acc-wallet-0003")],
        account_snapshot: [row.snapshot("acc-savings-002", 20000, "fixed(100)"), row.snapshot("acc-savings-002", 20300, "normal(200,10)"), row.snapshot("acc-savings-002", 20400, "fixed(300)"), row.snapshot("acc-savings-002", 20600, "fixed(999)")],
      }),
      ECONOMY,
    ),
  );
  const list = recordedOn(book, id("acc-savings-002"));
  // Today is 20500: the year began on 20135, when it held the 100 of 20000. The balance of 20600 is yet to come.
  assert.deepEqual(sparkOf(list, 20500), [{ day: 20135, value: 100 }, { day: 20300, value: 200 }, { day: 20400, value: 300 }, { day: 20500, value: 300 }]);
  assert.deepEqual(historyOf(list, 20500), [{ day: 20000, value: 100 }, { day: 20300, value: 200 }, { day: 20400, value: 300 }]);
  // On the day of a balance, there is nothing to add for today.
  assert.deepEqual(sparkOf(list, 20400).at(-1), { day: 20400, value: 300 });
  // Before the first balance, and without any, there is no line.
  assert.deepEqual(sparkOf(list, 19999), []);
  assert.deepEqual(sparkOf(recordedOn(book, id("acc-wallet-0003")), 20500), []);
});

test("what uses an account: transfers, salaries, bills, accounts that pay out to it and Startup Shares paid from it", () => {
  const book = bookOfExport(
    convert(
      file({
        account: [row.account("acc-savings-002", { name: "Savings" }), row.account("acc-checking-01", { name: "Checking", cash_flow_frequency: "*-*-01", cash_flow_destination_id: "acc-savings-002" }), row.account("acc-shares-0004", { name: "Shares" })],
        startup_share_account: [row.startup("acc-shares-0004")],
        transfer_template: [row.transfer("transfer-b", { name: "Save", from_account_id: "acc-checking-01", to_account_id: "acc-savings-002" }), row.transfer("transfer-a", { name: "Back", from_account_id: "acc-savings-002", to_account_id: "acc-checking-01" }), row.transfer("transfer-c", { name: "Elsewhere", from_account_id: "acc-checking-01", to_account_id: "acc-checking-01" })],
        salary: [row.salary("salary-1", { name: "Work", to_account_id: "acc-checking-01", pension_account_id: "acc-savings-002" })],
        bill_account: [row.billAccount("bills-1", { name: "Home", from_account_id: "acc-savings-002" })],
        share_change: [row.shareChange("change-1", "acc-shares-0004", { cash_account_id: "acc-savings-002" }), row.shareChange("change-2", "acc-shares-0004", { cash_account_id: "acc-savings-002" })],
        startup_share_option: [row.option("option-1", "acc-shares-0004", "acc-savings-002")],
      }),
      ECONOMY,
    ),
  );
  assert.deepEqual(usesOf(book, id("acc-savings-002")).map((u) => [u.what, u.name, u.how, u.href]), [
    ["Transfer", "Back", "from here", `/money/transfers/${id("transfer-a")}`],
    ["Transfer", "Save", "to here", `/money/transfers/${id("transfer-b")}`],
    ["Salary", "Work", "its pension is paid here", `/money/salaries/${id("salary-1")}`],
    ["Bills", "Home", "paid from here", `/money/bills/${id("bills-1")}`],
    ["Account", "Checking", "pays its growth out to here", `/balances/accounts/${id("acc-checking-01")}`],
    ["Startup shares", "Shares", "buys or sells shares with money from here", `/balances/accounts/${id("acc-shares-0004")}`],
    ["Startup shares", "Shares", "has options that are paid from here", `/balances/accounts/${id("acc-shares-0004")}`],
  ]);
  assert.deepEqual(usesOf(book, id("acc-shares-0004")), []);
});
