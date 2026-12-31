// A Bill Amount by the year is charged a twelfth on every recurrence of its
// Bill account, as in pefigo. That is the yearly amount in a year only when
// the Bill account pays once a month: where it doesn't, the numbers stay and
// the Bills' screens warn.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { billAccounts, billTotals, oncePerMonth } from "../src/calc/plans/index.ts";
import { billList } from "../src/screens/money/bills/list.ts";
import { type Tables, row } from "./made.ts";
import { bookOfTables, id, on } from "./money-made.ts";

const TODAY = dayOf("2026-06-15");

test("a recurrence is once a month when it matches one day in every month", () => {
  const once = (recurrence: string, today = TODAY) => oncePerMonth(recurrence, today);
  assert.deepEqual(["*-*-25", "*-*-01", "*-*-1", "*-*-28", "*-*-last"].map((r) => once(r)), [true, true, true, true, true]);
  // The 31st skips five months of a year, the 30th February, and the 29th every February but a leap year's.
  assert.deepEqual(["*-*-31", "*-*-30", "*-*-29"].map((r) => once(r)), [false, false, false]);
  // Also when the next February has a 29th, as from March 2027: the ones after it don't.
  assert.equal(once("*-*-29", dayOf("2027-03-01")), false);
  // Every third month, once a year, every day, twice a month, only in one year, and what isn't a date pattern.
  assert.deepEqual(["*-*/3-10", "*-06-15", "*-*-*", "*-*-*/15", "2026-*-25", "*-25"].map((r) => once(r)), [false, false, false, false, false, false]);
});

const CHECKING = "acc-checking-01";
const account = (name: string, recurrence: string) => row.billAccount(`bills-${name.toLowerCase()}`.padEnd(32, "0"), { name, from_account_id: CHECKING, recurrence });
const accountId = (name: string) => `bills-${name.toLowerCase()}`.padEnd(32, "0");
const billId = (name: string) => `bill-${name.toLowerCase()}`.padEnd(32, "0");
const bill = (name: string, of: string, more: Record<string, unknown> = {}) => row.bill(billId(name), accountId(of), { name, ...more });
const amount = (name: string, n: number, value: number, period: string, start = "2025-01-01", more: Record<string, unknown> = {}) => row.billAmount(`billamount-${name.toLowerCase()}-${n}`.padEnd(32, "0"), billId(name), { amount: `fixed(${value})`, start_date: dayOf(start), period, ...more });

function tables(): Tables {
  return {
    account: [row.account(CHECKING, { name: "Checking" })],
    bill_account: [account("Home", "*-*-28"), account("Quarterly", "*-*/3-10"), account("Thirtyfirst", "*-*-31"), account("Plain", "*-*/3-10")],
    bill: [
      bill("Road", "Home"),
      bill("Boat", "Quarterly"),
      bill("Chimney", "Quarterly"),
      bill("Union", "Thirtyfirst"),
      bill("Paper", "Plain"),
      // It was by the year until 2026, and is by the month since.
      bill("Was", "Plain"),
    ],
    bill_amount: [
      amount("Road", 0, 3600, "yearly"),
      amount("Boat", 0, 3600, "yearly"),
      amount("Chimney", 0, 300, "monthly"),
      amount("Union", 0, 2400, "yearly"),
      amount("Paper", 0, 250, "monthly"),
      amount("Was", 0, 1200, "yearly", "2025-01-01"),
      amount("Was", 1, 100, "monthly", "2026-01-01"),
    ],
  };
}

test("a Bill account with a Bill by the year that doesn't pay once a month says so, and its numbers are as they were", () => {
  const all = billAccounts(on(bookOfTables(tables()), TODAY));
  assert.deepEqual(
    all.map((a) => [a.name, a.yearlyOff]),
    [
      // Once a month: a twelfth twelve times is the yearly amount.
      ["Home", null],
      // Only monthly amounts today and from here on.
      ["Plain", null],
      // March, June, September and December: four charges of 3 600 / 12 = 300 are 1 200 in a year, not 3 600.
      ["Quarterly", { times: 4, bills: [id(billId("Boat"))] }],
      // Seven months have a 31st in the twelve from June 2026.
      ["Thirtyfirst", { times: 7, bills: [id(billId("Union"))] }],
    ],
  );
  // What is counted hasn't changed: a twelfth of the yearly amount a month, and the yearly amount a year.
  const quarterly = all.find((a) => a.name === "Quarterly")!;
  assert.deepEqual(quarterly.bills.map((b) => [b.name, b.monthly, b.yearly, b.byTheYear]), [["Boat", 300, 3600, true], ["Chimney", 300, 3600, false]]);
  assert.deepEqual([quarterly.monthly, quarterly.yearly], [600, 7200]);
  // 300 + 250 + 100 + 600 + 200.
  assert.deepEqual(billTotals(on(bookOfTables(tables()), TODAY)), { monthly: 1450, yearly: 17400 });
});

test("a Bill Amount by the year counts from the day it applies to the day it no longer does", () => {
  const made = tables();
  made["bill"] = [bill("Later", "Quarterly"), bill("Ended", "Quarterly")];
  made["bill_amount"] = [
    // By the month now, and by the year from 2027.
    amount("Later", 0, 100, "monthly"),
    amount("Later", 1, 1200, "yearly", "2027-01-01"),
    amount("Ended", 0, 2400, "yearly"),
  ];
  made["bill_end"] = [row.billEnd("billend-ended-0123456789abcdef01", billId("Ended"), dayOf("2026-06-01"))];
  const quarterly = billAccounts(on(bookOfTables(made), TODAY)).find((a) => a.name === "Quarterly")!;
  assert.deepEqual(quarterly.yearlyOff, { times: 4, bills: [id(billId("Later"))] });
});

test("the Bills' screens say what is counted, and that a year doesn't come to the yearly amount", () => {
  const list = billList(on(bookOfTables(tables()), TODAY));
  const line = (name: string) => list.accounts.find((a) => a.account.name === name)!;
  assert.equal(line("Home").yearlyOff, undefined);
  assert.equal(line("Plain").yearlyOff, undefined);
  assert.equal(
    line("Quarterly").yearlyOff,
    "A bill by the year is charged a twelfth of its yearly amount every time its bill account pays. This one pays every 3rd month on the 10th, 4 times in twelve months, so Boat is charged 4 twelfths of its yearly amount in them.",
  );
  assert.match(line("Thirtyfirst").yearlyOff!, /This one pays every month on the 31st, 7 times in twelve months, so Union is charged 7 twelfths of its yearly amount in them\.$/);
  // The Bill by the year has the warning on its own page too, and the one by the month hasn't.
  assert.deepEqual(line("Quarterly").bills.map((b) => [b.bill.name, b.yearlyOff === undefined]), [["Boat", false], ["Chimney", true]]);
  assert.equal(line("Quarterly").bills[0]!.yearlyOff, line("Quarterly").yearlyOff);

  // Two Bills by the year are named together, the one that costs more first, as the list has them.
  const made = tables();
  made["bill"]!.push(bill("Mooring", "Quarterly"));
  made["bill_amount"]!.push(amount("Mooring", 0, 6000, "yearly"));
  const both = billList(on(bookOfTables(made), TODAY)).accounts.find((a) => a.account.name === "Quarterly")!;
  assert.match(both.yearlyOff!, /so Mooring and Boat are charged 4 twelfths of their yearly amount in them\.$/);

  // The 29th: twelve times from March 2027, which has a leap year's February, and still not once in every month.
  const leap = tables();
  leap["bill_account"] = [account("Quarterly", "*-*-29")];
  const twelve = billList(on(bookOfTables(leap), dayOf("2027-03-01"))).accounts[0]!;
  assert.match(twelve.yearlyOff!, /This one pays every month on the 29th, which isn’t once in every month, so over a year Boat isn’t always charged its yearly amount\.$/);
});
