// A made-up household of the size the owner's is: about 25 accounts, 1,700
// balances, 55 Transfer Templates, 2 Salaries with all their parts, 26 Bills
// and 7 Events. For measuring how long the numbers take, and for trying what
// the recorded cases have little of. Nothing here is anyone's data.
import { dayOf } from "../src/calc/day.ts";
import type { Given, PlainGiven } from "../src/calc/plans/index.ts";
import type { TaxRow } from "../src/calc/tax.ts";
import type { Book } from "../src/model/book.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { rateKey, tableKey } from "../src/tax/answers.ts";
import { ECONOMY } from "./calc-cases-read.ts";
import { type Tables, file, row } from "./made.ts";

export const OWNER_TODAY = "2026-12-31";
const TODAY = dayOf(OWNER_TODAY);
/** The first of the month, a number of months after July 2020. */
const month = (n: number): number => dayOf(`${2020 + Math.floor((n + 6) / 12)}-${String(((n + 6) % 12) + 1).padStart(2, "0")}-01`);
/** 78 months of balances: July 2020 through December 2026. */
const MONTHS = 78;

// An ID as pefigo makes them: the kind and a number, 32 characters for most tables and 15 for accounts.
const id = (kind: string, n: number): string => `${kind}${String(n).padStart(32 - kind.length, "0")}`;
const account = (n: number): string => `acc${String(n).padStart(12, "0")}`;

/** The tables of the household, as pefigo exports them. */
export function ownerTables(): Tables {
  const types = ["Checking", "Savings", "Funds", "Pension", "Loans"].map((name, i) => row.accountType(`type${i}`, { name, color: `#${(i + 2) * 111111}`.slice(0, 7) }));
  const categories = ["Housing", "Food", "Transport", "Savings", "Fun", "Children"].map((name, i) => row.category(id("category", i), { name }));
  const events = [
    row.event("event0", TODAY + 200, { name: "New car" }),
    row.event("event1", TODAY + 420, { name: "Move" }),
    row.event("event2", TODAY + 700, { name: "A child" }),
    row.event("event3", TODAY - 300, { name: "New job" }),
    row.event("event4", TODAY + 1500, { name: "A summer house" }),
    row.event("event5", TODAY + 900, { name: "A year off", planned: false }),
    row.event("event6", TODAY + 1200, { name: "Abroad", planned: false }),
  ];
  // 24 accounts with balances, and one of startup shares, which has none.
  const accounts = Array.from({ length: 24 }, (_, i) => {
    const more: Record<string, unknown> = { name: `Account ${String.fromCharCode(65 + i)}`, type_id: `type${i % 5}`, budget_category_id: i % 4 === 3 ? id("category", 3) : null };
    if (i % 5 === 2) more["is_isk"] = 1;
    if (i === 1) more["balance_upper_limit"] = 150000;
    if (i % 5 === 4) Object.assign(more, { cash_flow_frequency: "*-*-28", cash_flow_destination_id: null });
    if (i === 6) Object.assign(more, { cash_flow_frequency: "*-12-31", cash_flow_destination_id: account(0) });
    if (i === 22) more["event_id"] = "event1";
    if (i === 23) more["event_id"] = "event5";
    return row.account(account(i), more);
  });
  accounts.push(row.account(account(24), { name: "Shares", type_id: "type2" }));
  const snapshots = [];
  for (let i = 0; i < 24; i++) {
    // The accounts of Events have none before today. The others one a month, and a few are uncertain.
    const months = i >= 22 ? 0 : i % 7 === 3 ? MONTHS - 1 : MONTHS;
    for (let m = 0; m < months; m++) {
      const balance = (i % 5 === 4 ? -1 : 1) * (20000 * (i + 1) + 950 * m + ((i * 37 + m * 11) % 900));
      snapshots.push(row.snapshot(account(i), month(m) + (i % 3), m % 30 === 7 && i % 6 === 1 ? `uniform(${balance - 500},${balance + 500})` : `fixed(${balance})`));
    }
  }
  const growth = [];
  for (let i = 0; i < 24; i++) {
    if (i % 5 === 0) continue;
    const funds = i % 5 === 2;
    growth.push(row.growth(id("growth", i), account(i), { model_type: funds ? "lognormal" : "fixed", annual_growth_rate: funds ? "normal(0.07,0.015)" : `fixed(${i % 5 === 4 ? 0.035 : 0.02})`, annual_volatility: funds ? "fixed(0.16)" : "fixed(0)", start_date: month(0) }));
    if (i % 10 === 4) growth.push(row.growth(id("growth", 100 + i), account(i), { annual_growth_rate: "fixed(0.041)", start_date: 30, event_id: "event1" }));
  }
  // 55 Transfer Templates: expenses, savings, income, and some by the share, of an Event or stopped.
  const transfers = [];
  const ends = [];
  for (let t = 0; t < 55; t++) {
    const more: Record<string, unknown> = { name: `Transfer ${String(t).padStart(2, "0")}`, priority: t % 4, recurrence: ["*-*-25", "*-*-27", "*-*-01", "*-*-28", "*-06-15"][t % 5], start_date: month(t % 40), budget_category_id: t % 3 === 0 ? null : id("category", t % 6) };
    if (t % 3 === 0) Object.assign(more, { from_account_id: account(t % 4), to_account_id: null });
    else if (t % 3 === 1) Object.assign(more, { from_account_id: account(t % 4), to_account_id: account(5 + (t % 17)) });
    else Object.assign(more, { from_account_id: null, to_account_id: account(t % 4) });
    if (t % 11 === 5) Object.assign(more, { amount_type: "percent", amount_percent: 0.1 + (t % 4) * 0.05, from_account_id: account(t % 4), to_account_id: account(7) });
    else more["amount_fixed"] = t % 13 === 6 ? `uniform(${900 + t * 10},${1100 + t * 10})` : `fixed(${500 + t * 75})`;
    if (t % 9 === 8) Object.assign(more, { event_id: `event${t % 7}`, start_date: 10 + t });
    if (t === 20) Object.assign(more, { event_id: "event0", start_date: 14, recurrence: "1970-01-15" });
    if (t % 14 === 13) more["enabled"] = false;
    transfers.push(row.transfer(id("transfer", t), more));
    if (t % 6 === 1) ends.push(row.transferEnd(id("transferend", t), id("transfer", t), month(60 + t)));
    if (t % 12 === 3) ends.push(row.transferEnd(id("transferend", 100 + t), id("transfer", t), 60, { event_id: "event2" }));
  }
  // Two Salaries: one before tax with a pension, leave and a change of job, one after tax.
  const salaries = [
    row.salary(id("salary", 0), { name: "First", to_account_id: account(0), pension_account_id: account(3), kommun: "MADEUP", forsamling: "MADEUP FÖRSAMLING", is_gross: true, budget_category_id: null }),
    row.salary(id("salary", 1), { name: "Second", to_account_id: account(1), recurrence: "*-*-27" }),
  ];
  const salaryAmounts = [
    ...[0, 14, 26, 38, 50, 62].map((m, k) => row.salaryAmount(id("salaryamount", k), id("salary", 0), { amount: `fixed(${42000 + k * 1800})`, start_date: month(m) })),
    row.salaryAmount(id("salaryamount", 6), id("salary", 0), { amount: "fixed(61000)", start_date: 0, event_id: "event3" }),
    ...[0, 20, 44, 66].map((m, k) => row.salaryAmount(id("salaryamount", 10 + k), id("salary", 1), { amount: `fixed(${29000 + k * 1500})`, start_date: month(m) })),
    row.salaryAmount(id("salaryamount", 14), id("salary", 1), { amount: "uniform(30000,36000)", start_date: 30, event_id: "event6" }),
  ];
  const salaryAdjustments = [
    row.salaryAdjustment(id("adjust", 0), id("salary", 0), { valid_from: month(0), sick_days_per_occasion: 2, sick_occasions_per_year: 2 }),
    row.salaryAdjustment(id("adjust", 1), id("salary", 0), { valid_from: month(48), vacation_days_per_year: 30, vab_days_per_year: 8 }),
    row.salaryAdjustment(id("adjust", 2), id("salary", 0), { valid_from: 0, vab_days_per_year: 12, event_id: "event2" }),
  ];
  const partial = [
    row.partialLeave(id("partial", 0), id("salary", 0), { start_date: month(30), end_date: month(36) }),
    row.partialLeave(id("partial", 1), id("salary", 0), { start_date: 200, end_date: 500, sjuk_days_per_year: 60, lagsta_days_per_year: 10, event_id: "event2" }),
  ];
  const full = [row.fullLeave(id("full", 0), id("salary", 0), { start_date: month(24), end_date: month(30) }), row.fullLeave(id("full", 1), id("salary", 0), { start_date: 0, end_date: 200, event_id: "event2" })];
  const salaryEnds = [row.salaryEnd(id("salaryend", 0), id("salary", 1), 0, { event_id: "event5" })];
  // 26 Bills on three Bill accounts: by the month and by the year, some in another currency, some of an Event.
  const billAccounts = [
    row.billAccount(id("bills", 0), { name: "Home", from_account_id: account(0), recurrence: "*-*-28" }),
    row.billAccount(id("bills", 1), { name: "Subscriptions", from_account_id: account(1), recurrence: "*-*-01", priority: 1 }),
    row.billAccount(id("bills", 2), { name: "Insurance", from_account_id: account(0), recurrence: "*-*-15", priority: 2 }),
  ];
  const bills = [];
  const billAmounts = [];
  const billEnds = [];
  for (let b = 0; b < 26; b++) {
    bills.push(row.bill(id("bill", b), id("bills", b % 3), { name: `Bill ${String(b).padStart(2, "0")}`, budget_category_id: b % 5 === 4 ? null : id("category", b % 6), enabled: b !== 17, event_id: b === 21 ? "event1" : b === 24 ? "event5" : null }));
    const inEvent = b === 21 || b === 24;
    billAmounts.push(row.billAmount(id("billamount", b), id("bill", b), { amount: `fixed(${89 + b * 37})`, start_date: inEvent ? 0 : month(b), period: b % 6 === 5 ? "yearly" : "monthly", currency: b % 9 === 4 ? "EUR" : "" }));
    if (b % 4 === 1) billAmounts.push(row.billAmount(id("billamount", 100 + b), id("bill", b), { amount: `fixed(${120 + b * 41})`, start_date: month(40 + b) }));
    if (b % 8 === 2) billEnds.push(row.billEnd(id("billend", b), id("bill", b), month(80 + b)));
  }
  return {
    account_type: types,
    transfer_template_category: categories,
    event: events,
    account: accounts,
    account_snapshot: snapshots,
    growth_model: growth,
    transfer_template: transfers,
    transfer_template_end: ends,
    salary: salaries,
    salary_amount: salaryAmounts,
    salary_adjustment: salaryAdjustments,
    partial_parental_leave: partial,
    full_parental_leave: full,
    salary_end: salaryEnds,
    bill_account: billAccounts,
    bill: bills,
    bill_amount: billAmounts,
    bill_end: billEnds,
    startup_share_account: [row.startup(account(24))],
    investment_round: [row.round(id("round", 0), account(24), { date: month(10), valuation: 40000000, pre_money_shares: 1000000, investment: 8000000 }), row.round(id("round", 1), account(24), { date: 300, valuation: 90000000, pre_money_shares: 1250000, investment: 15000000, event_id: "event4" })],
    share_change: [row.shareChange(id("change", 0), account(24), { date: month(12), delta_shares: 4000, total_price: 60000, cash_account_id: null }), row.shareChange(id("change", 1), account(24), { date: 30, delta_shares: -1000, total_price: 0, cash_account_id: account(0), event_id: "event4" })],
    startup_share_option: [row.option(id("option", 0), account(24), account(0), { shares: 2000, strike_price_per_share: 12, grant_date: month(14), end_date: TODAY + 800 })],
    special_date: [row.specialDate("day0", "2030-06-01", { name: "The loan is paid" }), row.specialDate("day1", "2045-01-01", { name: "Retirement", color: "#336699" })],
    swe_yearly_params: [2020, 2021, 2022, 2023, 2024, 2025, 2026].map((year, k) => row.yearly(id("yearly", k), { valid_from: dayOf(`${year}-01-01`), amount: 68200 + k * 1900, prisbasbelopp: 47600 + k * 2100, schablon_ranta: 0.0125 + k * 0.004, isk_fribelopp: k < 5 ? 0 : 150000 })),
    app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "2000")],
  };
}

export function ownerBook(): Book {
  return bookOfExport(convert(file(ownerTables()), ECONOMY));
}

// A made-up Tax Table: a tenth of the income up to 20,000 a month, in steps of 2,000, and 30 % of the whole above 80,000.
const TABLE: TaxRow[] = [...Array.from({ length: 40 }, (_, i) => ({ from: i * 2000 + (i === 0 ? 0 : 1), to: (i + 1) * 2000, percent: false, tax: Math.round(i * 2000 * (0.1 + i * 0.004)) })), { from: 80001, to: 0, percent: true, tax: 30 }];

/** What the household's numbers are worked out with: today, the made-up Tax Table for every year, and a euro at 11.5. */
export function ownerGiven(): Given {
  return { today: TODAY, tax: { tableNumber: () => 32, table: () => TABLE }, rates: { EUR: 11.5 } };
}

/** The same as plain data, as a Web Worker gets it: Skatteverket's rows as its open data has them, for every year of the Salaries. */
export function ownerPlainGiven(): PlainGiven {
  const years = Array.from({ length: 12 }, (_, i) => 2019 + i);
  const home = { kommun: "MADEUP", forsamling: "MADEUP FÖRSAMLING" };
  // Column 5, which a month of full parental leave is taxed by, is the same as column 1 here, as it is in ownerGiven.
  const rows = TABLE.map((r) => ({ "antal dgr": r.percent ? "30%" : "30B", "inkomst fr.o.m.": String(r.from), "inkomst t.o.m.": r.to === 0 ? "" : String(r.to), "kolumn 1": String(r.tax), "kolumn 5": String(r.tax) }));
  return {
    today: TODAY,
    tax: {
      rates: Object.fromEntries(years.map((year) => [rateKey(home, year), { "summa, exkl. kyrkoavgift": "32,25", "summa, inkl. kyrkoavgift": "33,25" }])),
      tables: Object.fromEntries(years.map((year) => [tableKey(32, year), rows])),
    },
    rates: { EUR: 11.5 },
  };
}

/** How many rows of each kind the household has. */
export function ownerSize(book: Book): Record<string, number> {
  return { accounts: book.account.length, balances: book.balance.length, transfers: book.transfer.length, salaries: book.salary.length, bills: book.bill.length, events: book.event.length };
}
