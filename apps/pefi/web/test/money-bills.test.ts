// What the Bills' screens work out besides their components: what the list
// says of each Bill account and Bill, held against pefigo's recorded answers,
// what is counted in the totals, what to say of a currency without a rate,
// and each check pefigo makes before it saves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Day, dayOf } from "../src/calc/day.ts";
import { givenOf, household } from "../src/calc/plans/index.ts";
import type { Book } from "../src/model/book.ts";
import { bookOfExport, convert } from "./pefigo.ts";
import { DEFAULT_BILL_RECURRENCE, amountDaysError, billAccountError, currencyError, endDateError, eventError, nameError, periodError, recurrenceError } from "../src/screens/money/bills/checks.ts";
import { billList, company, listed, missingRates, missingSaid, site } from "../src/screens/money/bills/list.ts";
import { ECONOMY, bookOf, cases, givenOf as givenOfCase, pefiId } from "./calc-cases-read.ts";
import { file, row } from "./made.ts";

const TODAY = dayOf("2026-06-15");
/** The Household of a Book on a day with these exchange rates, as the screens get one. */
const on = (book: Book, rates: Record<string, number> = {}, today: Day = TODAY) => household(book, givenOf({ today, tax: { rates: {}, tables: {} }, rates }));
const made = (tables: Parameters<typeof file>[0]) => bookOfExport(convert(file(tables), ECONOMY));
const near = (actual: number | undefined, expected: number, what: string) => assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-6, `${what}: ${actual} is not ${expected}`);

interface Recorded {
  id: string;
  name: string;
  bills: { id: string; name: string; in_baseline: boolean; current_period: string; monthly: number; yearly: number; charge_error?: string }[];
}

test("the list has pefigo's Bill accounts, Bills and amounts, in every reference case", (t) => {
  let [count, accounts, bills, unknown, unavailable] = [0, 0, 0, 0, 0];
  for (const c of cases()) {
    const expected = c.expect?.["bills"] as Recorded[] | { error: string } | undefined;
    if (!expected) continue;
    const book = bookOf(c);
    const list = billList(household(book, givenOfCase(c, book)));
    count++;
    if (!Array.isArray(expected)) {
      // pefigo's page fails. Here the list goes on with the names, and says which rate it is without.
      unknown++;
      assert.match(list.error!, /^converting Bill Amounts in EUR: no exchange rate from EUR to SEK/, c.name);
      assert.ok(list.missing.includes("EUR"), c.name);
      assert.ok(list.accounts.length > 0 && list.accounts.every((a) => a.bills.every((b) => b.shown === undefined)), c.name);
      assert.deepEqual([list.monthly, list.yearly], [0, 0], c.name);
      continue;
    }
    assert.equal(list.error, undefined, c.name);
    assert.deepEqual(
      list.accounts.map((a) => [a.account.id, a.account.name, a.bills.map((b) => b.bill.id)]),
      expected.map((a) => [pefiId(a.id), a.name, a.bills.map((b) => pefiId(b.id))]),
      c.name,
    );
    for (const [i, a] of expected.entries()) {
      accounts++;
      for (const [j, e] of a.bills.entries()) {
        const line = list.accounts[i]!.bills[j]!;
        const what = `${c.name}, ${e.name}`;
        bills++;
        near(line.shown?.monthly, e.monthly, `${what} a month`);
        near(line.shown?.yearly, e.yearly, `${what} a year`);
        assert.deepEqual([line.shown?.currentPeriod, line.shown?.inBaseline], [e.current_period, e.in_baseline], what);
        assert.equal(line.shown?.chargeError !== null, e.charge_error !== undefined, what);
        if (e.charge_error !== undefined) unavailable++;
      }
      // What a Bill account comes to is its Bills that the Baseline charges.
      const line = list.accounts[i]!;
      near(
        line.monthly,
        line.bills.filter((b) => !line.account.disabled && !b.bill.disabled && b.shown!.inBaseline).reduce((sum, b) => sum + b.shown!.monthly, 0),
        `${c.name}, ${a.name}`,
      );
    }
    near(
      list.monthly,
      list.accounts.reduce((sum, a) => sum + a.monthly, 0),
      c.name,
    );
  }
  t.diagnostic(`${count} cases, ${accounts} Bill accounts, ${bills} Bills, ${unknown} cases without a rate, ${unavailable} Bills whose charge is unavailable`);
  assert.ok(accounts > 0 && bills > 0 && unknown > 0 && unavailable > 0);
});

const pad = (text: string) => text.replaceAll(" ", "-").padEnd(32, "0");
const account = (name: string, more: Record<string, unknown> = {}) => row.billAccount(pad(`bills-${name}`), { name, ...more });
const bill = (name: string, of: string, more: Record<string, unknown> = {}) => row.bill(pad(`bill-${name}`), pad(`bills-${of}`), { name, ...more });
const amount = (of: string, value: number, more: Record<string, unknown> = {}) => row.billAmount(pad(`amount-${of}-${String(more["start_date"] ?? "")}`), pad(`bill-${of}`), { amount: `fixed(${value})`, ...more });

/** A household's bills: a home that is paid, subscriptions that are switched off, and what is only charged if an Event happens. */
const book = () =>
  made({
    event: [row.event("event-cabin-0001", dayOf("2026-01-01"), { name: "Cabin", planned: false })],
    account: [row.account("acc-checking-01", { name: "Checking" })],
    transfer_template_category: [row.category(pad("category-home"), { name: "Home" })],
    bill_account: [account("Home", { from_account_id: "acc-checking-01", recurrence: "*-*-28" }), account("Subscriptions", { enabled: false }), account("Empty")],
    bill: [
      bill("Rent", "Home", { budget_category_id: pad("category-home") }),
      bill("Insurance", "Home", { url: "https://www.forsakring.example.se/mina-sidor" }),
      bill("Paused", "Home", { enabled: false }),
      bill("Ended", "Home"),
      bill("Later", "Home"),
      bill("New", "Home"),
      bill("Cabin power", "Home", { event_id: "event-cabin-0001" }),
      bill("Music", "Subscriptions"),
    ],
    bill_amount: [
      amount("Rent", 9000),
      // 1 200 EUR a year.
      amount("Insurance", 1200, { period: "yearly", currency: "EUR" }),
      amount("Paused", 500),
      amount("Ended", 300),
      amount("Later", 700, { start_date: dayOf("2026-06-16") }),
      amount("Cabin power", 400, { start_date: 0, event_id: "event-cabin-0001" }),
      amount("Music", 120),
    ],
    bill_end: [row.billEnd(pad("end-ended"), pad("bill-Ended"), dayOf("2026-06-15"))],
  });

test("each Bill costs what its amount of today comes to a month, and one by the year in another currency by its rate", () => {
  const list = billList(on(book(), { EUR: 11.5 }));
  assert.equal(list.error, undefined);
  assert.deepEqual(list.missing, []);
  const home = list.accounts.find((a) => a.account.name === "Home")!;
  assert.equal(home.from, "Checking");
  assert.deepEqual(
    home.bills.map((b) => [b.bill.name, b.state, b.counted, b.shown!.monthly, b.shown!.yearly, b.shown!.currentPeriod]),
    [
      // The most a month first.
      ["Rent", "active", true, 9000, 108000, "monthly"],
      // 1 200 × 11,5 = 13 800 a year, 1 150 a month.
      ["Insurance", "active", true, 1150, 13800, "yearly"],
      ["Paused", "disabled", false, 500, 6000, "monthly"],
      // Only if the Cabin happens, which isn't planned: what it would cost.
      ["Cabin power", "active", false, 400, 4800, "monthly"],
      // An End is the first day nothing is charged: today counts.
      ["Ended", "ended", true, 0, 0, "monthly"],
      // Its only amount is to come: not started, as a Salary says it.
      ["Later", "later", true, 0, 0, "monthly"],
      ["New", "empty", true, 0, 0, "monthly"],
    ],
  );
  assert.equal(home.bills[0]!.category?.name, "Home");
  assert.equal(home.bills[1]!.company, "Example");
  assert.equal(home.bills[3]!.event?.name, "Cabin");
  // What is switched off, and what only an unplanned Event charges, isn't counted.
  assert.deepEqual([home.monthly, home.yearly], [10150, 121800]);
  const subscriptions = list.accounts.find((a) => a.account.name === "Subscriptions")!;
  assert.deepEqual([subscriptions.from, subscriptions.bills[0]!.counted, subscriptions.bills[0]!.shown!.monthly, subscriptions.monthly], [undefined, false, 120, 0]);
  assert.deepEqual([list.monthly, list.yearly], [10150, 121800]);
  assert.deepEqual(
    list.accounts.map((a) => a.account.name),
    ["Empty", "Home", "Subscriptions"],
  );
});

test("without the rate nothing can be counted, and the list says which currency it is", () => {
  const h = on(book());
  const list = billList(h);
  assert.equal(list.error, "converting Bill Amounts in EUR: no exchange rate from EUR to SEK");
  assert.deepEqual(list.missing, ["EUR"]);
  assert.deepEqual(missingRates(h), ["EUR"]);
  // Every Bill account and Bill is still there, by name, to open and change.
  const home = list.accounts.find((a) => a.account.name === "Home")!;
  assert.deepEqual(
    home.bills.map((b) => [b.bill.name, b.shown]),
    ["Cabin power", "Ended", "Insurance", "Later", "New", "Paused", "Rent"].map((name) => [name, undefined]),
  );
  assert.deepEqual([home.monthly, list.monthly, list.yearly], [0, 0, 0]);
  assert.equal(home.bills.find((b) => b.bill.name === "Paused")!.state, "disabled");
});

test("a Bill of an unplanned Event in a currency without a rate is unavailable, and the others are counted", () => {
  const tables = {
    event: [row.event("event-cabin-0001", dayOf("2026-01-01"), { name: "Cabin", planned: false })],
    bill_account: [account("Home")],
    bill: [bill("Rent", "Home"), bill("Cabin power", "Home", { event_id: "event-cabin-0001" })],
    bill_amount: [amount("Rent", 9000), amount("Cabin power", 40, { start_date: 0, event_id: "event-cabin-0001", currency: "USD" })],
  };
  const list = billList(on(made(tables)));
  assert.equal(list.error, undefined);
  assert.deepEqual(list.missing, ["USD"]);
  const cabin = list.accounts[0]!.bills.find((b) => b.bill.name === "Cabin power")!;
  assert.match(cabin.shown!.chargeError!, /no exchange rate from USD to SEK/);
  assert.equal(list.monthly, 9000);
});

test("the currencies without a rate are each said once, in order, and the economy's own needs none", () => {
  const tables = {
    bill_account: [account("Home")],
    bill: [bill("A", "Home"), bill("B", "Home")],
    bill_amount: [amount("A", 1, { currency: "USD" }), amount("A", 2, { currency: "EUR", start_date: 20500 }), amount("B", 3, { currency: "USD" }), amount("B", 4, { currency: "SEK", start_date: 20500 }), amount("B", 5, { currency: "GBP", start_date: 20600 })],
  };
  assert.deepEqual(missingRates(on(made(tables))), ["EUR", "GBP", "USD"]);
  assert.deepEqual(missingRates(on(made(tables), { EUR: 11.5, GBP: 13 })), ["USD"]);
  assert.deepEqual(missingRates(on(made(tables), { EUR: 11.5, GBP: 13, USD: 10 })), []);
  assert.equal(listed(["EUR"]), "EUR");
  assert.equal(listed(["EUR", "USD"]), "EUR and USD");
  assert.equal(listed(["EUR", "GBP", "USD"]), "EUR, GBP and USD");
  assert.equal(missingSaid(["EUR"], "SEK"), "There is no exchange rate from EUR to SEK, so bills in it can’t be counted.");
  assert.equal(missingSaid(["EUR", "USD"], "SEK"), "There is no exchange rate from EUR and USD to SEK, so bills in them can’t be counted.");
});

test("who a Bill is paid to is read from its link, as pefigo reads it", () => {
  assert.equal(company("https://www.example.com/pay"), "Example");
  assert.equal(company("https://minasidor.bolaget.example.se"), "Example");
  assert.equal(company("https://example.se"), "Example");
  assert.equal(company("https://localhost"), "");
  assert.equal(company(""), "");
});

test("only the name of a public website is asked for its icon", () => {
  assert.equal(site("https://www.Example.com/pay?customer=123"), "www.example.com");
  assert.equal(site("http://user:pw@example.se:8080/"), "example.se");
  for (const link of ["", "example.com", "ftp://example.com", "https://localhost/", "https://192.168.1.1/", "https://[::1]/"]) assert.equal(site(link), "", link);
  assert.equal(company("not a link"), "");
});

test("pefigo's checks of a Bill account and a Bill", () => {
  assert.equal(DEFAULT_BILL_RECURRENCE, "*-*-01");
  assert.equal(nameError("Home"), undefined);
  assert.equal(nameError(""), "It needs a name.");
  assert.equal(recurrenceError("*-*-01"), undefined);
  assert.match(recurrenceError("each month")!, /Not a date pattern/);
  const known = (id: string) => id === "here";
  assert.equal(billAccountError("here", known), undefined);
  assert.equal(billAccountError(null, known), "A bill needs a bill account.");
  assert.equal(billAccountError("", known), "A bill needs a bill account.");
  assert.equal(billAccountError("gone", known), "That bill account no longer exists.");
  assert.equal(eventError(null, known), undefined);
  assert.equal(eventError("gone", known), "That Event no longer exists.");
});

test("pefigo's checks of a Bill's amounts and Ends", () => {
  const [start, end] = [dayOf("2026-08-01"), dayOf("2026-12-01")];
  assert.deepEqual(amountDaysError({ start, end }), {});
  // An amount may be without an end.
  assert.deepEqual(amountDaysError({ start, end: undefined }), {});
  assert.deepEqual(amountDaysError({ start: undefined, end }), { start: "It needs a start date." });
  assert.match(amountDaysError({ start, end: start }).end!, /has to be after the start/);
  assert.deepEqual(endDateError({ start, end: undefined }), {});
  assert.deepEqual(endDateError({ start: undefined, end: undefined }), { start: "It needs an End Date." });
  assert.equal(periodError("monthly"), undefined);
  assert.equal(periodError("yearly"), undefined);
  // Without one it is by the month.
  assert.equal(periodError(""), undefined);
  assert.equal(periodError("weekly"), 'Period "weekly" is not monthly or yearly.');
  assert.equal(currencyError(""), undefined);
  for (const code of ["EUR", "SEK", "USD", "GBP"]) assert.equal(currencyError(code), undefined);
  assert.equal(currencyError("NOK"), 'Currency "NOK" is not one of EUR, SEK, USD and GBP.');
  assert.equal(currencyError("eur"), 'Currency "eur" is not one of EUR, SEK, USD and GBP.');
});
