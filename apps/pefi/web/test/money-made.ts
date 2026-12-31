// A made-up household for the tests of Money: a few accounts, and transfers
// in every state the list knows. Nothing here is anyone's data.
import { type Day, dayOf } from "../src/calc/day.ts";
import { type Household, givenOf, household, ratesOf } from "../src/calc/plans/index.ts";
import type { Book } from "../src/model/book.ts";
import { importedId } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { type Tables, file, row } from "./made.ts";

export const ECONOMY = "00000000-0000-4000-8000-000000000001";
export const TODAY = "2026-06-15";

/** The id here of what the made-up export has under an id. */
export const id = (old: string): string => importedId(ECONOMY, old)!;

/** The Household of a Book on a day, as the screens get one. None of this needs Skatteverket's tables. */
export const on = (book: Book, today: Day): Household => household(book, givenOf({ today, tax: { rates: {}, tables: {} }, rates: ratesOf(book) }));

export const bookOfTables = (tables: Tables): Book => bookOfExport(convert(file(tables), ECONOMY));

const day = dayOf;

export const ids = {
  checking: "acc-checking-01",
  savings: "acc-savings-002",
  cabin: "acc-cabinloan03",
  housing: "category-housing-0123456789abcde",
  fun: "category-fun-0123456789abcdef012",
  move: "event-move-0001",
  yearOff: "event-yearoff-1",
  rent: "transfer-rent-0123456789abcdef01",
  saving: "transfer-saving-0123456789abcdef",
  pay: "transfer-pay-0123456789abcdef012",
  later: "transfer-later-0123456789abcdef0",
  old: "transfer-old-0123456789abcdef012",
  off: "transfer-off-0123456789abcdef012",
  gift: "transfer-gift-0123456789abcdef01",
  sabbatical: "transfer-sabbatical-0123456789ab",
  cabinPayment: "transfer-cabin-0123456789abcdef0",
  tv: "transfer-tv-0123456789abcdef0123",
  tvLater: "transfer-tv-0123456789abcdef0124",
  topUp: "transfer-topup-0123456789abcdef0",
  home: "bills-home-0123456789abcdef01234",
  power: "bill-power-0123456789abcdef01234",
  water: "bill-water-0123456789abcdef01234",
  acme: "salary-acme-0123456789abcdef0123",
};

/** Two accounts and one of an Event that isn't planned, a Salary, a Bill account with two Bills, and twelve Transfer Templates. */
export function tables(): Tables {
  return {
    account_type: [row.accountType("type-everyday-1", { name: "Everyday", color: "#2a78d6" }), row.accountType("type-savings-01", { name: "Savings", color: "#1baf7a" })],
    transfer_template_category: [row.category(ids.housing, { name: "Housing", color: "#eda100" }), row.category(ids.fun, { name: "Fun", color: "#8250df" })],
    event: [row.event(ids.move, day("2027-03-01"), { name: "Move" }), row.event(ids.yearOff, day("2028-01-01"), { name: "A year off", planned: false })],
    account: [
      row.account(ids.checking, { name: "Checking", type_id: "type-everyday-1" }),
      row.account(ids.savings, { name: "Savings", type_id: "type-savings-01" }),
      row.account(ids.cabin, { name: "Cabin loan", event_id: ids.yearOff }),
    ],
    account_snapshot: [row.snapshot(ids.checking, day("2026-06-01"), "fixed(40000)"), row.snapshot(ids.savings, day("2026-06-01"), "fixed(100000)")],
    transfer_template: [
      row.transfer(ids.rent, { name: "Rent", from_account_id: ids.checking, amount_fixed: "fixed(9000)", recurrence: "*-*-27", start_date: day("2025-01-01"), budget_category_id: ids.housing, created_at: 1767182400 }),
      row.transfer(ids.saving, { name: "Saving", from_account_id: ids.checking, to_account_id: ids.savings, amount_type: "percent", amount_fixed: "fixed(0)", amount_percent: 0.1, recurrence: "*-*-27", priority: 2, start_date: day("2025-01-01"), created_at: 1767182401 }),
      row.transfer(ids.pay, { name: "Pay", to_account_id: ids.checking, amount_fixed: "uniform(30000,32000)", recurrence: "*-*-25", start_date: day("2025-01-01"), created_at: 1767182402 }),
      row.transfer(ids.later, { name: "Later", from_account_id: ids.checking, amount_fixed: "fixed(500)", recurrence: "*-*-27", start_date: day("2027-01-01"), created_at: 1767182403 }),
      row.transfer(ids.old, { name: "Old", from_account_id: ids.checking, amount_fixed: "fixed(700)", recurrence: "*-*-27", start_date: day("2024-01-01"), created_at: 1767182404 }),
      row.transfer(ids.off, { name: "Off", from_account_id: ids.checking, amount_fixed: "fixed(300)", recurrence: "*-*-27", start_date: day("2025-01-01"), enabled: false, created_at: 1767182405 }),
      row.transfer(ids.gift, { name: "Gift", from_account_id: ids.savings, amount_fixed: "fixed(2500)", recurrence: "2026-09-01", start_date: day("2026-09-01"), created_at: 1767182406 }),
      row.transfer(ids.sabbatical, { name: "Sabbatical", from_account_id: ids.savings, to_account_id: ids.checking, amount_fixed: "fixed(20000)", recurrence: "*-*-25", start_date: 0, event_id: ids.yearOff, created_at: 1767182407 }),
      row.transfer(ids.cabinPayment, { name: "Cabin payment", from_account_id: ids.checking, to_account_id: ids.cabin, amount_fixed: "fixed(4000)", recurrence: "*-*-27", start_date: day("2025-01-01"), created_at: 1767182408 }),
      // Two that are alike but for their days are one group.
      row.transfer(ids.tv, { name: "Streaming", from_account_id: ids.checking, amount_fixed: "fixed(129)", recurrence: "*-*-27", start_date: day("2025-01-01"), budget_category_id: ids.fun, created_at: 1767182409 }),
      row.transfer(ids.tvLater, { name: "Streaming", from_account_id: ids.checking, amount_fixed: "fixed(149)", recurrence: "*-*-27", start_date: day("2026-09-01"), budget_category_id: ids.fun, created_at: 1767182410 }),
      // An uncertain amount between two accounts: Payday asks for it.
      row.transfer(ids.topUp, { name: "Top-up", from_account_id: ids.checking, to_account_id: ids.savings, amount_fixed: "uniform(1000,2000)", recurrence: "*-*-25", priority: 1, start_date: day("2025-01-01"), created_at: 1767182411 }),
    ],
    transfer_template_end: [
      row.transferEnd("end-old-0123456789abcdef01234567", ids.old, day("2025-12-01")),
      row.transferEnd("end-tv-0123456789abcdef012345678", ids.tv, day("2026-09-01")),
      row.transferEnd("end-rent-0123456789abcdef0123456", ids.rent, 0, { event_id: ids.move }),
    ],
    salary: [row.salary(ids.acme, { name: "Acme", to_account_id: ids.checking })],
    salary_amount: [row.salaryAmount("amount-acme-0123456789abcdef0123", ids.acme, { amount: "fixed(41000)", start_date: day("2025-01-01") })],
    bill_account: [row.billAccount(ids.home, { name: "Home", from_account_id: ids.checking, recurrence: "*-*-28" })],
    bill: [row.bill(ids.power, ids.home, { name: "Power", budget_category_id: ids.housing }), row.bill(ids.water, ids.home, { name: "Water", budget_category_id: ids.housing })],
    bill_amount: [
      row.billAmount("billamount-power-0123456789abcde", ids.power, { amount: "fixed(800)", start_date: day("2025-01-01") }),
      row.billAmount("billamount-water-0123456789abcde", ids.water, { amount: "fixed(3600)", start_date: day("2025-01-01"), period: "yearly" }),
    ],
  };
}

export const made = (today = TODAY): Household => on(bookOfTables(tables()), dayOf(today));
