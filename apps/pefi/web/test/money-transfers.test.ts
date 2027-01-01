// The list of Transfer Templates, held against pefigo's recorded rows, and
// what the list says for each state. The checks pefigo makes before it saves,
// what its form does with a transfer that is charged once, and what a copy has.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { household } from "../src/calc/plans/index.ts";
import type { Row } from "platform/sync/store.ts";
import { amountTypeError, endError, eventError, nameError, onceOnStart, recurrenceError, recurrenceWritten, startError } from "../src/screens/money/transfers/checks.ts";
import { copyOf } from "../src/screens/money/transfers/duplicate.ts";
import { type Line, listOf, markOf, rowOf, stateNames, storedOf } from "../src/screens/money/transfers/list.ts";
import { directionOf, recurrenceLong, recurring, routeSaid } from "../src/screens/money/transfers/said.ts";
import { transferTemplates } from "../src/calc/plans/index.ts";
import { bookOf, cases, givenOf, pefiTemplateId } from "./calc-cases-read.ts";
import { bookOfTables, id, ids, made, on, tables } from "./money-made.ts";
import { row } from "./made.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A row as pefigo recorded it, with what the list shows of it. */
const shown = (line: Line): unknown => ({ id: line.id, state: stateNames[line.state], amount: line.amount, members: line.members.map(shown) });
const recorded = (row: any): unknown => ({ id: row.id.startsWith("group-") || row.id.startsWith("bill-account-") ? row.id.replace(/^(group-|bill-account-)(.*)$/, (_: string, kind: string, old: string) => kind + pefiTemplateId(old)) : pefiTemplateId(row.id), state: row.state, amount: row.amount, members: (row.members ?? []).map(recorded) });

test("the list has pefigo's rows in pefigo's order, with its states, amounts and sums, in every reference case", (t) => {
  let [count, rows, failing] = [0, 0, 0];
  for (const c of cases()) {
    const book = bookOf(c);
    const h = household(book, givenOf(c, book));
    const want = c.expect["schedule"];
    if (want.error !== undefined) {
      assert.throws(() => listOf(h), c.name);
      failing++;
      continue;
    }
    const list = listOf(h);
    const lines = list.sections.flatMap((s) => s.lines);
    assert.deepEqual(lines.map(shown), want.rows.map(recorded), c.name);
    assert.equal(list.monthlyIncome, want.monthly_income, c.name);
    assert.equal(list.monthlyExpenses, 0 - want.monthly_expenses, c.name);
    assert.equal(list.monthlyLeft, want.monthly_income + want.monthly_expenses, c.name);
    assert.deepEqual(list.leftOut.map((l) => l.id), want.left_out.map((l: any) => pefiTemplateId(l.id)), c.name);
    assert.equal(list.unavailable.length, want.unavailable.length, c.name);
    // Each section is one recurrence, or the ones that are charged once.
    for (const section of list.sections) assert.ok(section.lines.length > 0 && (section.heading === "Once") === section.lines.every((l) => l.once !== undefined), `${c.name}: ${section.heading}`);
    count++;
    rows += lines.length;
  }
  t.diagnostic(`${count} cases, ${rows} rows, and ${failing} cases where pefigo's page fails too`);
  assert.ok(count > 400 && rows > 900);
});

/** A text with plain spaces where dates and amounts have ones that don't break. */
const plain = <T extends string | undefined>(text: T): T => text?.replace(/[\u00a0\u202f]/g, " ") as T;

/** A line of the made-up household, with its texts in plain spaces. */
const lineOf = (name: string): Line => {
  const said = (line: Line): Line => ({ ...line, configured: plain(line.configured), when: plain(line.when), members: line.members.map(said) });
  const line = listOf(made())
    .sections.flatMap((s) => s.lines)
    .find((l) => l.name === name);
  assert.ok(line, name);
  return said(line);
};

test("the list is in sections by recurrence, in the schedule's order", () => {
  const list = listOf(made());
  assert.deepEqual(
    list.sections.map((s) => [s.heading, s.lines.map((l) => l.name)]),
    [
      ["Every month on the 25th", ["Acme", "Pay", "Top-up"]],
      ["Every month on the 27th", ["Later", "Off", "Old", "Rent", "Streaming", "Saving"]],
      ["Every month on the 28th", ["Home"]],
      ["Once", ["Gift"]],
    ],
  );
  // pefigo's count: a row once, and a Bill account by its Bills.
  assert.equal(list.count, 12);
  assert.equal(list.monthlyIncome, 72000);
  assert.equal(list.monthlyExpenses, 9000 + 129 + 800 + 300);
  assert.equal(list.monthlyLeft, 72000 - 10229);
});

test("an active transfer shows what it moves today", () => {
  const rent = lineOf("Rent");
  assert.deepEqual([rent.state, rent.amount, rent.direction, rent.route], ["active", 9000, "expense", "Checking → Expenses"]);
  // Its fixed amount is what it moves, so it isn't said twice.
  assert.equal(rent.configured, undefined);
  // The End is in an Event, at the Event's date.
  assert.equal(rent.when, "Until 1 Mar 2027");
  assert.equal(rent.category?.name, "Housing");
  assert.equal(rent.href, `/money/transfers/${id(ids.rent)}`);
  // An uncertain amount is shown by its mean.
  assert.deepEqual([lineOf("Pay").amount, lineOf("Pay").direction, lineOf("Pay").route], [31000, "income", "Income → Checking"]);
});

test("a share of the balance shows its percentage next to what that is today", () => {
  const saving = lineOf("Saving");
  assert.deepEqual([saving.state, saving.direction, saving.route, saving.configured, saving.priority], ["active", "move", "Checking → Savings", "10 %", 2]);
  assert.equal(saving.amount, rowOf(transferTemplates(made()).rows, id(ids.saving))!.amount);
});

test("an inactive transfer moves nothing, and says when it starts or when it ended", () => {
  const later = lineOf("Later");
  assert.deepEqual([later.state, later.amount, later.configured, later.when], ["inactive", 0, "500 kr", "Starts 1 Jan 2027"]);
  const old = lineOf("Old");
  assert.deepEqual([old.state, old.amount, old.configured, old.when], ["inactive", 0, "700 kr", "Ended 1 Dec 2025"]);
  // Its mark says which of the two, in the words that the Salaries and the Bills have.
  assert.deepEqual([later.mark, old.mark, lineOf("Rent").mark, lineOf("Off").mark], ["Not started", "Ended", "Active", "Disabled"]);
  assert.equal(markOf({ state: "inactive", start: "1970-01-01", end: null }, "2026-06-15"), "Nothing now");
});

test("a disabled transfer moves nothing and keeps its amount", () => {
  const off = lineOf("Off");
  assert.deepEqual([off.state, off.amount, off.configured, off.when], ["disabled", 0, "300 kr", undefined]);
});

test("one that is charged once is under Once, with its day", () => {
  const gift = lineOf("Gift");
  assert.deepEqual([gift.once, gift.state, gift.when], ["2026-09-01", "inactive", "Starts 1 Sep 2026"]);
});

test("transfers that are alike are one row with its members, each with its days", () => {
  const group = lineOf("Streaming");
  assert.deepEqual([group.state, group.amount, group.href], ["active", 129, undefined]);
  assert.deepEqual(
    group.members.map((m) => [m.state, m.amount, m.configured, m.when, m.href]),
    [
      ["active", 129, undefined, "1 Jan 2025 to 1 Sep 2026", `/money/transfers/${id(ids.tv)}`],
      ["inactive", 0, "149 kr", "Starts 1 Sep 2026", `/money/transfers/${id(ids.tvLater)}`],
    ],
  );
});

test("the row of a Salary or of a Bill account leads to it, and a Bill to the Bill", () => {
  const acme = lineOf("Acme");
  assert.deepEqual([acme.source, acme.amount, acme.href], ["salary", 41000, `/money/salaries/${id(ids.acme)}`]);
  const home = lineOf("Home");
  assert.deepEqual([home.source, home.amount, home.href], ["bill", 1100, `/money/bills/${id(ids.home)}`]);
  // A Bill by the year is a twelfth of it each month.
  assert.deepEqual(
    home.members.map((m) => [m.name, m.amount, m.href]),
    [
      ["Power", 800, `/money/bills/item/${id(ids.power)}`],
      ["Water", 300, `/money/bills/item/${id(ids.water)}`],
    ],
  );
});

test("what the Baseline leaves out is listed with why", () => {
  const { leftOut } = listOf(made());
  assert.deepEqual(
    leftOut.map((l) => [l.name, l.route, plain(l.does), l.why]),
    [
      ["Sabbatical", "Savings → Checking", "20 000 kr, every month on the 25th", "Only if A year off happens"],
      ["Cabin payment", "Checking → Cabin loan", "4 000 kr, every month on the 27th", "Uses an account of an Event that isn’t planned"],
    ],
  );
  // And isn't a row.
  assert.equal(rowOf(transferTemplates(made()).rows, id(ids.sabbatical)), undefined);
});

test("a recurrence in the sentence of a transfer's page, and whether it repeats", () => {
  assert.equal(recurrenceLong("*-*-25"), "every month on the 25th");
  assert.equal(plain(recurrenceLong("2028-03-01")), "once, on 1 March 2028");
  assert.deepEqual([recurring("*-*-25"), recurring("2028-03-01"), recurring("")], [true, false, false]);
});

test("a transfer without a from account is income, and without a to account an expense", () => {
  const name = (account: string) => account.toUpperCase();
  assert.deepEqual([directionOf(null, "a"), directionOf("a", null), directionOf("a", "b"), directionOf(null, null)], ["income", "expense", "move", "income"]);
  assert.deepEqual([routeSaid(null, "a", name), routeSaid("a", null, name), routeSaid("a", "b", name)], ["Income → A", "A → Expenses", "A → B"]);
});

test("the checks pefigo makes before it saves a Transfer Template", () => {
  assert.equal(nameError(""), "It needs a name.");
  assert.equal(nameError("Rent"), undefined);
  assert.equal(amountTypeError("fixed"), undefined);
  assert.equal(amountTypeError("percent"), undefined);
  assert.equal(amountTypeError("share"), 'Transfer template amount type "share" is not fixed or percent.');
  assert.equal(startError(undefined), "It needs a start date.");
  // Day 0 is how pefigo stores no date.
  assert.equal(startError(0), "It needs a start date.");
  assert.equal(startError(dayOf("2026-01-01")), undefined);
  assert.equal(endError(undefined), "An End needs a date.");
  assert.equal(endError(0), "An End needs a date.");
  // An End before the Start is saved, as in pefigo.
  assert.equal(endError(dayOf("2001-01-01")), undefined);
  assert.equal(recurrenceError({ recurrence: "*-*-25", onceOffset: null }, false), undefined);
  assert.equal(recurrenceError({ recurrence: "2028-03-01", onceOffset: null }, false), undefined);
  assert.match(recurrenceError({ recurrence: "", onceOffset: null }, false)!, /^Not a date pattern/);
  assert.match(recurrenceError({ recurrence: "25", onceOffset: null }, false)!, /^Not a date pattern/);
  assert.match(recurrenceError({ recurrence: "*-*", onceOffset: null }, false)!, /^Not a date pattern/);
  assert.match(recurrenceError({ recurrence: "soon-*-1", onceOffset: null }, false)!, /^Not a date pattern/);
  // In an Event, once is days after the Event's date, and has no pattern.
  assert.equal(recurrenceError({ recurrence: "", onceOffset: 30 }, true), undefined);
  assert.match(recurrenceError({ recurrence: "", onceOffset: null }, true)!, /^Not a date pattern/);
  assert.match(recurrenceError({ recurrence: "", onceOffset: 30 }, false)!, /^Not a date pattern/);
  assert.equal(typeof eventError, "function");
});

test("a transfer that becomes one charged once is charged on its Start, as in pefigo's form", () => {
  const monthly = { recurrence: "*-*-25", onceOffset: null, start: "2026-03-01", startOffset: null, event: null };
  // The field offers a day of its own, and the Start's is taken.
  assert.deepEqual(recurrenceWritten(monthly, { recurrence: "2026-06-15" }), { recurrence: "2026-03-01" });
  assert.equal(onceOnStart({ ...monthly, recurrence: "2026-03-01" }), true);
  assert.equal(onceOnStart(monthly), false);
  // Without a Start, the Start is that day.
  assert.deepEqual(recurrenceWritten({ ...monthly, start: "" }, { recurrence: "2026-06-15" }), { recurrence: "2026-06-15", start: "2026-06-15" });
  // A change that keeps it recurring is written as it is.
  assert.deepEqual(recurrenceWritten(monthly, { recurrence: "*-*-27" }), { recurrence: "*-*-27" });
});

test("the day of one that is charged on its Start moves the Start with it", () => {
  const once = { recurrence: "2026-03-01", onceOffset: null, start: "2026-03-01", startOffset: null, event: null };
  assert.deepEqual(recurrenceWritten(once, { recurrence: "2026-04-10" }), { recurrence: "2026-04-10", start: "2026-04-10" });
  // One that is charged once on another day than its Start keeps its Start.
  const apart = { ...once, start: "2026-01-01" };
  assert.equal(onceOnStart(apart), false);
  assert.deepEqual(recurrenceWritten(apart, { recurrence: "2026-04-10" }), { recurrence: "2026-04-10" });
  // Back to recurring, the Start stays.
  assert.deepEqual(recurrenceWritten(once, { recurrence: "*-*-25" }), { recurrence: "*-*-25" });
});

test("in an Event, once and the Start are days after the Event's date", () => {
  const monthly = { recurrence: "*-*-25", onceOffset: null, start: "", startOffset: 14, event: "event" };
  assert.deepEqual(recurrenceWritten(monthly, { recurrence: "", onceOffset: 0 }), { recurrence: "", onceOffset: 14 });
  const once = { recurrence: "", onceOffset: 14, start: "", startOffset: 14, event: "event" };
  assert.equal(onceOnStart(once), true);
  assert.deepEqual(recurrenceWritten(once, { onceOffset: 30 }), { onceOffset: 30, startOffset: 30 });
  // No offset is the Event's own date.
  assert.equal(onceOnStart({ ...once, onceOffset: 0, startOffset: null }), true);
});

test("a copy has everything of the transfer and of its Ends but the order pefigo stored it in", () => {
  const h = made();
  const transfer = h.book.transfer.find((t) => t.id === id(ids.rent))!;
  const stored = { ...transfer, order: 7, importedAt: 123 } as Row<"transfer">;
  const copy = copyOf(stored, h.book.transferEnd, 1234567);
  assert.deepEqual(copy.transfer, {
    name: "Rent",
    from: id(ids.checking),
    to: null,
    amountType: "fixed",
    amount: "9000",
    percent: 0,
    priority: 0,
    recurrence: "*-*-27",
    onceOffset: null,
    start: "2025-01-01",
    startOffset: null,
    disabled: false,
    noCashflow: false,
    category: id(ids.housing),
    event: null,
    createdAt: 1234567,
  });
  // Whether it is left out of the Cashflows is the transfer's own, and the copy's too.
  assert.equal(copyOf({ ...stored, noCashflow: true }, [], 1).transfer.noCashflow, true);
  assert.equal("order" in copy.transfer, false);
  assert.equal("importedAt" in copy.transfer, false);
  assert.equal("id" in copy.transfer, false);
  // Its End is the copy's too, in the same Event. The Ends of other transfers aren't.
  assert.deepEqual(copy.ends, [{ date: "", offset: 0, event: id(ids.move), createdAt: 1234567 }]);
  assert.equal(copyOf(h.book.transfer.find((t) => t.id === id(ids.pay))!, h.book.transferEnd, 1).ends.length, 0);
});

test("while the list can't be worked out, what is stored stands in for it: by name, without a number, each with its page", () => {
  // A Bill in a currency without a rate: the Transfer Schedule fails, and the list with it.
  const made = tables();
  made.bill_amount = [...made.bill_amount!, row.billAmount("billamount-usd-0123456789abcdef0", ids.power, { amount: "fixed(20)", start_date: dayOf("2026-01-01"), currency: "USD" })];
  const h = on(bookOfTables(made), dayOf("2026-06-15"));
  assert.throws(() => listOf(h), /no exchange rate from USD to SEK/);
  const stored = storedOf(h.book);
  assert.deepEqual(stored.map((s) => [s.heading, s.lines.length]), [["Transfers", 12], ["Salaries", 1], ["Bill accounts", 1]]);
  const [transfers, salaries, bills] = stored;
  assert.deepEqual(transfers!.lines.map((l) => l.name), ["Cabin payment", "Gift", "Later", "Off", "Old", "Pay", "Rent", "Sabbatical", "Saving", "Streaming", "Streaming", "Top-up"]);
  assert.deepEqual(transfers!.lines.find((l) => l.name === "Rent"), { id: id(ids.rent), name: "Rent", route: "Checking → Expenses", when: "Every month on the 27th", event: undefined, disabled: false, href: `/money/transfers/${id(ids.rent)}` });
  assert.deepEqual(transfers!.lines.find((l) => l.name === "Sabbatical")!.event, "A year off");
  assert.equal(transfers!.lines.find((l) => l.name === "Off")!.disabled, true);
  assert.equal(transfers!.lines.find((l) => l.name === "Gift")!.when, "Once, on 1\u00a0Sep\u00a02026");
  assert.deepEqual(salaries!.lines, [{ id: id(ids.acme), name: "Acme", route: "Income → Checking", when: "Every month on the 25th", event: undefined, disabled: false, href: `/money/salaries/${id(ids.acme)}` }]);
  // The Bill account is the way to the Bill that is wrong.
  assert.deepEqual(bills!.lines, [{ id: id(ids.home), name: "Home", route: "Checking → Expenses", when: "Every month on the 28th", event: undefined, disabled: false, href: `/money/bills/${id(ids.home)}` }]);
  // An economy with nothing that moves money has nothing to stand in.
  assert.deepEqual(storedOf({ ...h.book, transfer: [], salary: [], billAccount: [] }), []);
});
