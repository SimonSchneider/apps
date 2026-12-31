// What the Balances place works out: an account's balance on a day, the
// change since, the day's total, the table, and what a field takes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import type { Book } from "../src/model/book.ts";
import { balanceId, importedId } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { checkIn, sameAsLast } from "../src/screens/balances/checkin.ts";
import { byName, groupsOf } from "../src/screens/balances/order.ts";
import { asOf, before, latest, onDay, recordedOn, valueOf } from "../src/screens/balances/recorded.ts";
import { balancesOf, columnsOf, moveDate, tableOf } from "../src/screens/balances/table.ts";
import { readAmount } from "../src/ui/fields/stored.ts";
import { file, row, type Tables } from "./made.ts";

const ECONOMY = "00000000-0000-4000-8000-000000000001";
const id = (old: string): string => importedId(ECONOMY, old)!;
const bookOf = (tables: Tables): Book => bookOfExport(convert(file(tables), ECONOMY));

const JAN1 = 20454; // 2026-01-01
const FEB1 = 20485;
const MAR1 = 20513;

/** Two types, four accounts that take balances, one of an Event that isn't planned, and a Startup Share account. */
function made(): Book {
  return bookOf({
    account_type: [row.accountType("type-b-savings", { name: "Savings", color: "#112233" }), row.accountType("type-a-loans00", { name: "Loans", color: null })],
    event: [row.event("event-cabin-01", 21000, { planned: false })],
    account: [
      row.account("acc-checking-01", { name: "Checking", type_id: "type-b-savings" }),
      row.account("acc-buffer-0002", { name: "Buffer", type_id: "type-b-savings" }),
      row.account("acc-mortgage-03", { name: "Mortgage", type_id: "type-a-loans00" }),
      row.account("acc-wallet-0004", { name: "Wallet" }),
      row.account("acc-cabin-00005", { name: "Cabin loan", type_id: "type-a-loans00", event_id: "event-cabin-01" }),
      row.account("acc-startup-006", { name: "Shares" }),
    ],
    startup_share_account: [row.startup("acc-startup-006")],
    account_snapshot: [
      row.snapshot("acc-checking-01", JAN1, "fixed(10000)"),
      row.snapshot("acc-checking-01", FEB1, "fixed(12500.5)"),
      row.snapshot("acc-checking-01", MAR1, "fixed(9000)"),
      row.snapshot("acc-buffer-0002", JAN1, "uniform(100000,200000)"),
      row.snapshot("acc-mortgage-03", FEB1, "fixed(-2000000)"),
      row.snapshot("acc-mortgage-03", MAR1, "fixed(-1990000)"),
      row.snapshot("acc-cabin-00005", MAR1, "fixed(-500000)"),
    ],
  });
}

test("an account's balance on a day is its latest one on or before it", () => {
  const book = made();
  const checking = recordedOn(book, id("acc-checking-01"));
  assert.deepEqual(checking.map((r) => [r.date, r.mean]), [["2026-01-01", 10000], ["2026-02-01", 12500.5], ["2026-03-01", 9000]]);
  assert.equal(asOf(checking, JAN1 - 1), undefined);
  assert.equal(asOf(checking, JAN1)!.mean, 10000);
  assert.equal(asOf(checking, FEB1 - 1)!.mean, 10000);
  assert.equal(asOf(checking, FEB1)!.mean, 12500.5);
  assert.equal(asOf(checking, MAR1 + 400)!.mean, 9000);
  // Before a day leaves out that day, and on a day is that day only.
  assert.equal(before(checking, FEB1)!.mean, 10000);
  assert.equal(before(checking, JAN1), undefined);
  assert.equal(onDay(checking, FEB1)!.mean, 12500.5);
  assert.equal(onDay(checking, FEB1 + 1), undefined);
  // The latest is the one with the last date, whatever today is.
  assert.equal(latest(checking)!.date, "2026-03-01");
  assert.equal(latest(recordedOn(book, id("acc-wallet-0004"))), undefined);
});

test("an uncertain balance counts as its mean, and says that it is uncertain", () => {
  const [buffer] = recordedOn(made(), id("acc-buffer-0002"));
  assert.equal(buffer!.mean, 150000);
  assert.equal(buffer!.uncertain, true);
  assert.equal(recordedOn(made(), id("acc-checking-01"))[0]!.uncertain, false);
  assert.deepEqual(valueOf("normal(500000,25000)"), { kind: "normal", mean: 500000, stddev: 25000 });
  // Nothing is 0, as an empty amount is in pefigo, and what can't be read is no value.
  assert.deepEqual(valueOf(""), { kind: "fixed", value: 0 });
  assert.equal(valueOf("about a thousand"), undefined);
  assert.equal(valueOf("normal(1,0)"), undefined);
});

test("accounts are grouped by Account Type in the types' order, and those without one come last", () => {
  const groups = groupsOf(made());
  assert.deepEqual(groups.map((g) => [g.name, g.accounts.map((a) => a.name)]), [
    ["Loans", ["Cabin loan", "Mortgage"]],
    ["Savings", ["Buffer", "Checking"]],
    ["Uncategorized", ["Shares", "Wallet"]],
  ]);
  // A type without a color has the charts' color of its place among the types as the Book has them, and the accounts without a type pefigo's grey.
  assert.deepEqual(groups.map((g) => [g.paint.color, g.paint.own]), [["var(--chart-1)", false], ["#112233", true], ["#999999", true]]);
  // pefigo's order is the database's: capitals before small letters, and then by id.
  const names = [{ name: "b", id: "1" }, { name: "B", id: "2" }, { name: "a", id: "4" }, { name: "a", id: "3" }].sort(byName);
  assert.deepEqual(names.map((n) => n.id), ["2", "3", "4", "1"]);
});

test("the check-in of a day has every account with its last balance, the day's, and the change", () => {
  const day = checkIn(made(), MAR1);
  assert.deepEqual(day.groups.map((g) => [g.name, g.rows.map((r) => r.account.name)]), [["Loans", ["Mortgage"]], ["Savings", ["Buffer", "Checking"]], ["Uncategorized", ["Wallet"]]]);
  const [mortgage, buffer, checking, wallet] = day.groups.flatMap((g) => g.rows);
  // Recorded that day: the change is since the last balance before it.
  assert.deepEqual([checking!.entered!.mean, checking!.last!.mean, checking!.last!.date, checking!.change], [9000, 12500.5, "2026-02-01", -3500.5]);
  assert.deepEqual([mortgage!.entered!.mean, mortgage!.last!.date, mortgage!.change], [-1990000, "2026-02-01", 10000]);
  // Not recorded that day: its last balance stands, and nothing changed.
  assert.deepEqual([buffer!.entered, buffer!.last!.mean, buffer!.last!.date, buffer!.change], [undefined, 150000, "2026-01-01", undefined]);
  assert.deepEqual([wallet!.entered, wallet!.last, wallet!.change], [undefined, undefined, undefined]);
  // A Startup Share account takes no balances, and an account of an Event that isn't planned is out of the way.
  assert.deepEqual(day.quiet.map((r) => [r.account.name, r.quiet]), [["Cabin loan", "event"]]);
});

test("the day's total is the sum of what was recorded and the change in Net Worth", () => {
  const book = made();
  // 9 000 and −1 990 000 in sight, and −500 000 on the account that is out of the way, which is a first balance.
  assert.deepEqual(checkIn(book, MAR1).total, { count: 2, of: 4, recorded: 9000 - 1990000 - 500000, change: -3500.5 + 10000 - 500000 });
  // A first balance changes Net Worth by all of it.
  assert.deepEqual(checkIn(book, JAN1).total, { count: 2, of: 4, recorded: 160000, change: 160000 });
  // A day without balances.
  assert.deepEqual(checkIn(book, MAR1 + 1).total, { count: 0, of: 4, recorded: 0, change: 0 });
  // The change is what Net Worth differs by from the day before: every account at its balance on or before each day.
  const held = (day: number) => book.account.reduce((sum, a) => sum + (asOf(recordedOn(book, a.id), day)?.mean ?? 0), 0);
  for (const day of [JAN1, FEB1, MAR1]) assert.equal(checkIn(book, day).total.change, held(day) - held(day - 1));
});

test("an account that was hidden on this device is out of the way, and still counts", () => {
  const day = checkIn(made(), MAR1, new Set([id("acc-checking-01")]));
  assert.deepEqual(day.groups.flatMap((g) => g.rows.map((r) => r.account.name)), ["Mortgage", "Buffer", "Wallet"]);
  assert.deepEqual(day.quiet.map((r) => [r.account.name, r.quiet]), [["Cabin loan", "event"], ["Checking", "hidden"]]);
  assert.deepEqual(day.total, { count: 1, of: 3, recorded: 9000 - 1990000 - 500000, change: -3500.5 + 10000 - 500000 });
});

test("same as last time is the last balance again, for the accounts in sight that have none that day", () => {
  const book = made();
  assert.deepEqual(sameAsLast(checkIn(book, MAR1)), [{ account: id("acc-buffer-0002"), amount: "uniform(100000,200000)" }]);
  // On a later day, every account that has ever had a balance. The one without any has nothing to repeat.
  assert.deepEqual(sameAsLast(checkIn(book, MAR1 + 30)).map((s) => s.amount), ["-1990000", "uniform(100000,200000)", "9000"]);
});

test("the table has a row for every day with a balance, newest first, and a column for every account", () => {
  const book = made();
  const table = tableOf(book);
  // A Startup Share account without balances has no column.
  assert.deepEqual(table.accounts.map((a) => a.name), ["Cabin loan", "Mortgage", "Buffer", "Checking", "Wallet"]);
  assert.deepEqual(table.rows.map((r) => r.date), ["2026-03-01", "2026-02-01", "2026-01-01"]);
  assert.deepEqual(table.rows.map((r) => r.cells.map((c) => c?.mean)), [
    [-500000, -1990000, undefined, 9000, undefined],
    [undefined, -2000000, undefined, 12500.5, undefined],
    [undefined, undefined, 150000, 10000, undefined],
  ]);
  // Each cell against the row beneath, where no balance counts as 0, as in pefigo.
  assert.deepEqual(table.rows.map((r) => r.marks), [
    ["down", "up", "same", "down", "same"],
    ["same", "down", "same", "up", "same"],
    ["same", "same", "up", "up", "same"],
  ]);
  // What the accounts held together, each at its latest balance on or before the day.
  assert.deepEqual(table.rows.map((r) => r.held), [-500000 - 1990000 + 150000 + 9000, -2000000 + 150000 + 12500.5, 160000]);
  // Only some of the accounts: the days are those with a balance of one of them.
  assert.deepEqual(tableOf(book, book.account.filter((a) => a.name === "Buffer")).rows.map((r) => r.date), ["2026-01-01"]);
  // A Startup Share account that has balances from pefigo gets a column, so that they can be seen.
  const odd = bookOf({ account: [row.account("acc-startup-006")], startup_share_account: [row.startup("acc-startup-006")], account_snapshot: [row.snapshot("acc-startup-006", JAN1, "fixed(1)")] });
  assert.equal(columnsOf(odd).length, 1);
  assert.equal(columnsOf(book).some((a) => a.startup), false);
});

test("a date's balances are those of every account, and move together unless one is in the way", () => {
  const book = made();
  assert.deepEqual(balancesOf(book, "2026-03-01").map((b) => b.id).sort(), ["acc-cabin-00005", "acc-checking-01", "acc-mortgage-03"].map((a) => balanceId(id(a), MAR1)).sort());
  const free = moveDate(book, "2026-03-01", "2026-03-15");
  assert.equal("moved" in free && free.moved.length, 3);
  // Checking and the mortgage have a balance on both days.
  assert.deepEqual(moveDate(book, "2026-03-01", "2026-02-01"), { error: "Checking and 1 more already have a balance on 2026-02-01. Remove one of the two first." });
  assert.deepEqual(moveDate(book, "2026-01-01", "2026-02-01"), { error: "Checking already has a balance on 2026-02-01. Remove one of the two first." });
  assert.deepEqual(moveDate(book, "2026-03-01", "1 March"), { error: "Not a date. Write it as 2026-03-25." });
  assert.deepEqual(moveDate(book, "2026-03-01", "2026-02-30"), { error: "Not a date. Write it as 2026-03-25." });
  // The same date moves nothing, and is no error.
  assert.equal("moved" in moveDate(book, "2026-03-01", "2026-03-01"), true);
});

test("a balance's field takes a number, a sum, and a range, and stores them as pefigo does", () => {
  // The check-in and the table take what the kit's compact amount field takes, which may be left empty.
  const stored = (text: string) => readAmount(text, true) || "empty";
  assert.equal(stored("12500"), "12500");
  assert.equal(stored("12500.50"), "12500.5");
  assert.equal(stored("-2000000"), "-2000000");
  assert.equal(stored("500+23*1.23"), "528.29");
  assert.equal(stored("(100+50)*2"), "300");
  assert.equal(stored("1e6"), "1000000");
  assert.equal(stored("normal(500000, 25000)"), "normal(500000,25000)");
  assert.equal(stored("uniform(100000,200000)"), "uniform(100000,200000)");
  assert.equal(stored("fixed(7)"), "7");
  // As a phone's number keys and Swedish habits give it, as every amount in pefi is typed.
  assert.equal(stored("12 500,50"), "12500.5");
  assert.equal(stored("12\u00a0500"), "12500");
  assert.equal(stored("\u22122 000 000"), "-2000000");
  assert.equal(stored("normal(500 000; 25 000,5)"), "normal(500000,25000.5)");
  assert.equal(stored(" 42 "), "42");
  // Nothing, or only spaces, removes the balance.
  assert.equal(stored(""), "empty");
  assert.equal(stored("   "), "empty");
  assert.equal(readAmount("", true), "");
  assert.equal(readAmount("0.1+0.2", true), "0.30000000000000004");
});

test("what isn't an amount says why", () => {
  const error = (text: string) => {
    try {
      return readAmount(text, true) && "value";
    } catch (err) {
      return (err as Error).message;
    }
  };
  for (const none of ["abc", "12k", "1e999", "12..5", "+"]) assert.match(error(none), /^That isn’t an amount\./, none);
  // pefigo takes neither of these: a range needs a lower end below its upper end, and a spread above zero.
  assert.match(error("uniform(5,5)"), /needs the lowest below the highest/);
  assert.match(error("uniform(9;5)"), /needs the lowest below the highest/);
  assert.match(error("normal(5,0)"), /has to be above zero/);
  assert.match(error("normal(5)"), /^Write normal\(/);
  assert.match(error("1/0"), /divide by zero/);
  assert.match(error("(1+2"), /parenthesis/);
  assert.equal(error("1e308*10"), "That number is too large.");
  // A number that the server has no room for.
  assert.equal(error("1e200"), "That number is too long to keep.");
  assert.throws(() => readAmount("abc", true), /isn’t an amount/);
  assert.equal(dayOf("2026-01-01"), JAN1);
});
