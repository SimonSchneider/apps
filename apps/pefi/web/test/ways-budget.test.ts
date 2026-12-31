// The budget counts a recurring Transfer Template by its share of a month:
// what it is charged in the twelve months that start with this one, a twelfth
// of it. pefigo counts every one in full, also one that is charged once a
// year. Every number here is worked out by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { chargesInYear } from "../src/calc/plans/charges.ts";
import { type Ways, PEFI, PEFIGO, budget, givenOf, household, ratesOf } from "../src/calc/plans/index.ts";
import { importedId } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { budgeted, timesSaid } from "../src/screens/money/budget/entries.ts";
import { ECONOMY } from "./calc-cases-read.ts";
import { type Tables, file, row } from "./made.ts";

const id = (old: string): string => importedId(ECONOMY, old)!;
const TODAY = "2026-06-15";
const on = (tables: Tables, ways?: Ways, today = TODAY) => {
  const book = bookOfExport(convert(file(tables), ECONOMY));
  return household(book, givenOf({ today: dayOf(today), tax: { rates: {}, tables: {} }, rates: ratesOf(book), ways }));
};

test("a recurrence is counted by the days it matches in the twelve months that start with this month", () => {
  // From the middle of June 2026: June 2026 through May 2027.
  const june = (recurrence: string) => chargesInYear(recurrence, dayOf("2026-06-15"));
  assert.equal(june("*-*-25"), 12);
  // The first of the month counts though today is after it: the months are whole.
  assert.equal(june("*-*-01"), 12);
  // March, June, September and December.
  assert.equal(june("*-*/3-01"), 4);
  assert.equal(june("*-*/2-10"), 6);
  assert.equal(june("*-01-15"), 1);
  // The 31st: July, August, October, December, January, March and May have one.
  assert.equal(june("*-*-31"), 7);
  // Every month but February has a 30th.
  assert.equal(june("*-*-30"), 11);
  // The last day of every month, whichever it is.
  assert.equal(june("*-*-last"), 12);
  // Every day: 2027 is no leap year.
  assert.equal(june("*-*-*"), 365);
  // The next 29 February is in 2028.
  assert.equal(june("*-02-29"), 0);
  // Only the months of 2027: January through May.
  assert.equal(june("2027-*-25"), 5);
  assert.equal(june("*-*-32"), 0);
  // What isn't a date pattern is never charged, and has no count.
  assert.equal(june("*-25"), undefined);

  // From March 2027 through February 2028, which has a 29th.
  const march = (recurrence: string) => chargesInYear(recurrence, dayOf("2027-03-31"));
  assert.deepEqual([march("*-*-*"), march("*-02-29"), march("*-*-31"), march("*-*-last")], [366, 1, 7, 12]);
});

const CHECKING = "acc-checking-01";
const SAVINGS = "acc-savings-002";
const HOUSING = "category-housing-0123456789abcde";
const FUN = "category-fun-0123456789abcdef012";
const SAVED = "category-saved-0123456789abcdef0";
const expense = (name: string, amount: number, recurrence: string, category: string, more: Record<string, unknown> = {}) =>
  row.transfer(`transfer-${name.toLowerCase()}`.padEnd(32, "0"), { name, from_account_id: CHECKING, amount_fixed: `fixed(${amount})`, recurrence, start_date: dayOf("2025-01-01"), budget_category_id: category, ...more });

/** Expenses that are charged every month, once a year, every third month, on the 31st, every day and on 29 February. */
function tables(): Tables {
  return {
    account: [row.account(CHECKING, { name: "Checking" }), row.account(SAVINGS, { name: "Savings" })],
    account_snapshot: [row.snapshot(CHECKING, dayOf("2026-06-01"), "fixed(40000)")],
    transfer_template_category: [row.category(HOUSING, { name: "Housing" }), row.category(FUN, { name: "Fun" }), row.category(SAVED, { name: "Saved" })],
    transfer_template: [
      expense("Rent", 9000, "*-*-27", HOUSING),
      expense("Insurance", 12000, "*-01-15", HOUSING),
      expense("Water", 1200, "*-*/3-01", HOUSING),
      expense("Gym", 600, "*-*-31", FUN),
      expense("Coffee", 30, "*-*-*", FUN),
      expense("Leap", 50, "*-02-29", FUN),
    ],
  };
}

const shape = (h: ReturnType<typeof on>) => budget(h).categories.map((c) => [c.name, c.total, c.items.map((i) => [i.name, i.amount, i.share && [i.share.charge, i.share.times]])]);

test("the budget has each transfer's share of a month", () => {
  assert.equal(PEFI.budgetCountsEveryCharge, false);
  const mine = budget(on(tables()));
  assert.deepEqual(shape(on(tables())), [
    [
      "Housing",
      // 9 000 + 1 000 + 400.
      10400,
      [
        // Every month: in full, and nothing to explain.
        ["Rent", 9000, null],
        // Once in the twelve months: 12 000 / 12.
        ["Insurance", 1000, [12000, 1]],
        // Four times: 1 200 × 4 / 12.
        ["Water", 400, [1200, 4]],
      ],
    ],
    [
      "Fun",
      // 912,50 + 350. The 29 February isn't in the twelve months, so it is charged nothing and isn't in the budget.
      1262.5,
      [
        // Every day, 365 times: 30 × 365 / 12.
        ["Coffee", 912.5, [30, 365]],
        // Seven months have a 31st: 600 × 7 / 12.
        ["Gym", 350, [600, 7]],
      ],
    ],
  ]);
  assert.equal(mine.grandTotal, 11662.5);
  assert.equal(mine.categories[0]!.share, 10400 / 11662.5);
  assert.deepEqual(mine.categories[0]!.items.map((i) => i.chartValue), [9000, 1000, 400]);
});

test("counted as pefigo does, each is there in full", () => {
  assert.deepEqual(shape(on(tables(), PEFIGO)), [
    ["Housing", 22200, [["Insurance", 12000, null], ["Rent", 9000, null], ["Water", 1200, null]]],
    ["Fun", 680, [["Gym", 600, null], ["Leap", 50, null], ["Coffee", 30, null]]],
  ]);
});

test("which transfers are in the budget is as it was: those that apply today, whatever ends or starts later", () => {
  const made = tables();
  made["transfer_template"] = [
    // It ends in two weeks, and still counts as it does today.
    expense("Insurance", 12000, "*-01-15", HOUSING),
    // Ended, not started yet, switched off, and charged on one day only: none is in.
    expense("Old", 2400, "*-01-15", HOUSING),
    expense("Later", 2400, "*-01-15", HOUSING, { start_date: dayOf("2026-07-01") }),
    expense("Off", 2400, "*-01-15", HOUSING, { enabled: false }),
    expense("Once", 2400, "2026-09-01", HOUSING),
    // Without a category it is in no budget.
    expense("Loose", 2400, "*-01-15", null as unknown as string),
  ];
  made["transfer_template_end"] = [row.transferEnd("end-insurance-0123456789abcdef01", "transfer-insurance".padEnd(32, "0"), dayOf("2026-07-01")), row.transferEnd("end-old-0123456789abcdef01234567", "transfer-old".padEnd(32, "0"), dayOf("2026-06-01"))];
  assert.deepEqual(shape(on(made)), [["Housing", 1000, [["Insurance", 1000, [12000, 1]]]]]);
});

test("a share of what an account holds counts by the charge that a month of transfers gives it", () => {
  const made = tables();
  made["transfer_template"] = [
    row.transfer("transfer-pay-0123456789abcdef012", { name: "Pay", to_account_id: CHECKING, amount_fixed: "fixed(30000)", recurrence: "*-*-25", start_date: dayOf("2025-01-01") }),
    // A tenth of Checking, every third month. After a month's pay Checking has 30 000, so one charge is 3 000: 3 000 × 4 / 12.
    row.transfer("transfer-saving-0123456789abcdef", { name: "Saving", from_account_id: CHECKING, to_account_id: SAVINGS, amount_type: "percent", amount_fixed: "fixed(0)", amount_percent: 0.1, recurrence: "*-*/3-27", priority: 1, start_date: dayOf("2025-01-01"), budget_category_id: SAVED }),
  ];
  assert.deepEqual(shape(on(made)), [["Saved", 1000, [["Saving", 1000, [3000, 4]]]]]);
});

test("a Salary and a Bill count by their recurrence too, and a yearly Bill Amount is a twelfth on every charge as before", () => {
  const BONUS = "salary-bonus-0123456789abcdef012";
  const QUARTERLY = "bills-quarter-0123456789abcdef01";
  const MONTHLY = "bills-month-0123456789abcdef0123";
  const bill = (name: string, account: string, amount: number, period: string) => {
    const billId = `bill-${name.toLowerCase()}`.padEnd(32, "0");
    return { bill: row.bill(billId, account, { name, budget_category_id: HOUSING }), amount: row.billAmount(`billamount-${name.toLowerCase()}`.padEnd(32, "0"), billId, { amount: `fixed(${amount})`, start_date: dayOf("2025-01-01"), period }) };
  };
  const bills = [bill("Power", MONTHLY, 800, "monthly"), bill("Road", MONTHLY, 3600, "yearly"), bill("Chimney", QUARTERLY, 300, "monthly"), bill("Boat", QUARTERLY, 3600, "yearly")];
  const made: Tables = {
    ...tables(),
    transfer_template: [],
    // A bonus of 24 000 every 20 December.
    salary: [row.salary(BONUS, { name: "Bonus", to_account_id: CHECKING, recurrence: "*-12-20", budget_category_id: FUN })],
    salary_amount: [row.salaryAmount("amount-bonus-0123456789abcdef012", BONUS, { amount: "fixed(24000)", start_date: dayOf("2025-01-01") })],
    bill_account: [row.billAccount(MONTHLY, { name: "Home", from_account_id: CHECKING, recurrence: "*-*-28" }), row.billAccount(QUARTERLY, { name: "Quarterly", from_account_id: CHECKING, recurrence: "*-*/3-10" })],
    bill: bills.map((b) => b.bill),
    bill_amount: bills.map((b) => b.amount),
  };
  assert.deepEqual(shape(on(made)), [
    // 24 000 once in twelve months.
    ["Fun", 2000, [["Bonus", 2000, [24000, 1]]]],
    [
      "Housing",
      // 800 + 300 + 100 + 100.
      1300,
      [
        // On a Bill account that is charged every month, nothing changed: 800, and a twelfth of 3 600.
        ["Power", 800, null],
        ["Road", 300, null],
        // On one that is charged every third month, each charge is there four times: 300 × 4 / 12,
        // and a twelfth of 3 600 on each of the four charges, which is 300 × 4 / 12 as well.
        ["Boat", 100, [300, 4]],
        ["Chimney", 100, [300, 4]],
      ],
    ],
  ]);
});

test("the Budget's screen says why an entry isn't what it is charged", () => {
  const mine = budgeted(on(tables()));
  assert.deepEqual(
    mine.categories.map((c) => [c.name, c.entries.map((e) => [e.name, e.amount, e.shared])]),
    [
      [
        "Housing",
        [
          ["Rent", 9000, undefined],
          ["Insurance", 1000, { charge: 12000, when: "every year on 15 January", times: "once" }],
          ["Water", 400, { charge: 1200, when: "every 3rd month on the 1st", times: "4 times" }],
        ],
      ],
      [
        "Fun",
        [
          ["Coffee", 912.5, { charge: 30, when: "every day", times: "365 times" }],
          ["Gym", 350, { charge: 600, when: "every month on the 31st", times: "7 times" }],
        ],
      ],
    ],
  );
  assert.equal(mine.categories[0]!.entries[1]!.href, `/money/transfers/${id("transfer-insurance".padEnd(32, "0"))}`);
  assert.deepEqual([0, 1, 2, 3].map(timesSaid), ["never", "once", "twice", "3 times"]);
});
