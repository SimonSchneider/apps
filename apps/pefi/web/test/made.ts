// Made-up exports of pefigo for the tests: rows as its database has them, with
// every column. Nothing here is anyone's data.

export const SCHEMA = "0034_share_change_cash_account.sql";

/** When the made-up exports were made: long enough ago that today is after it. */
export const AT = "2026-01-01T12:00:00Z";
export const AT_MS = 1767268800000;

type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

const names = [
  "account",
  "account_snapshot",
  "account_type",
  "app_setting",
  "bill",
  "bill_account",
  "bill_amount",
  "bill_end",
  "event",
  "full_parental_leave",
  "growth_model",
  "investment_round",
  "partial_parental_leave",
  "salary",
  "salary_adjustment",
  "salary_amount",
  "salary_end",
  "share_change",
  "special_date",
  "startup_share_account",
  "startup_share_option",
  "swe_yearly_params",
  "transfer_template",
  "transfer_template_category",
  "transfer_template_end",
];

/** An export as pefigo's Settings page gives it, with every table. */
export function file(tables: Tables = {}, at = AT): { schema_version: string; exported_at: string; tables: Tables } {
  return { schema_version: SCHEMA, exported_at: at, tables: { ...Object.fromEntries(names.map((name) => [name, []])), ...tables } };
}

// pefigo writes these times in milliseconds in some tables and in seconds in others.
const ms = { created_at: 1767182400123, updated_at: 1767182400456 };
const s = { created_at: 1767182400, updated_at: 1767182401 };

export const row = {
  account: (id: string, more: Row = {}): Row => ({
    id,
    name: `Account ${id}`,
    owner_id: null,
    ...ms,
    balance_upper_limit: null,
    cash_flow_frequency: null,
    cash_flow_destination_id: null,
    type_id: null,
    budget_category_id: null,
    is_isk: 0,
    event_id: null,
    ...more,
  }),
  snapshot: (account_id: string, date: number, balance: string): Row => ({ account_id, date, balance }),
  accountType: (id: string, more: Row = {}): Row => ({ id, name: `Type ${id}`, color: "#00ff00", ...more }),
  category: (id: string, more: Row = {}): Row => ({ id, name: `Category ${id}`, color: "#ff8800", ...s, ...more }),
  event: (id: string, date: number, more: Row = {}): Row => ({ id, name: `Event ${id}`, date, planned: true, ...ms, ...more }),
  growth: (id: string, account_id: string, more: Row = {}): Row => ({
    id,
    account_id,
    model_type: "fixed",
    annual_growth_rate: "fixed(0.05)",
    annual_volatility: "fixed(0)",
    start_date: 20454,
    end_date: null,
    ...ms,
    event_id: null,
    ...more,
  }),
  transfer: (id: string, more: Row = {}): Row => ({
    id,
    name: `Transfer ${id}`,
    from_account_id: null,
    to_account_id: null,
    amount_type: "fixed",
    amount_fixed: "fixed(1500)",
    amount_percent: 0,
    priority: 0,
    recurrence: "*-*-01",
    start_date: 20454,
    enabled: true,
    ...s,
    budget_category_id: null,
    event_id: null,
    ...more,
  }),
  transferEnd: (id: string, transfer_template_id: string, date: number, more: Row = {}): Row => ({ id, transfer_template_id, date, event_id: null, ...s, ...more }),
  salary: (id: string, more: Row = {}): Row => ({
    id,
    name: `Salary ${id}`,
    to_account_id: null,
    priority: 0,
    recurrence: "*-*-25",
    budget_category_id: null,
    enabled: true,
    ...s,
    pension_account_id: null,
    kommun: "",
    forsamling: "",
    church_member: false,
    is_gross: false,
    event_id: null,
    ...more,
  }),
  salaryAmount: (id: string, salary_id: string, more: Row = {}): Row => ({ id, salary_id, amount: "fixed(40000)", start_date: 20454, ...s, event_id: null, ...more }),
  salaryAdjustment: (id: string, salary_id: string, more: Row = {}): Row => ({
    id,
    salary_id,
    valid_from: 20454,
    vacation_days_per_year: 25,
    sick_days_per_occasion: 0,
    sick_occasions_per_year: 0,
    vab_days_per_year: 0,
    ...s,
    event_id: null,
    ...more,
  }),
  partialLeave: (id: string, salary_id: string, more: Row = {}): Row => ({
    id,
    salary_id,
    start_date: 20819,
    end_date: 20970,
    sjuk_days_per_year: 40,
    lagsta_days_per_year: 0,
    skipped_work_days_per_year: 0,
    ...s,
    event_id: null,
    ...more,
  }),
  fullLeave: (id: string, salary_id: string, more: Row = {}): Row => ({ id, salary_id, start_date: 20970, end_date: 21062, sjuk_days_per_week: 5, ...s, event_id: null, ...more }),
  salaryEnd: (id: string, salary_id: string, date: number, more: Row = {}): Row => ({ id, salary_id, date, event_id: null, ...s, ...more }),
  billAccount: (id: string, more: Row = {}): Row => ({ id, name: `Bills ${id}`, from_account_id: null, recurrence: "*-*-01", priority: 0, enabled: true, ...s, ...more }),
  bill: (id: string, bill_account_id: string, more: Row = {}): Row => ({ id, bill_account_id, name: `Bill ${id}`, budget_category_id: null, enabled: true, notes: "", url: "", ...s, event_id: null, ...more }),
  billAmount: (id: string, bill_id: string, more: Row = {}): Row => ({ id, bill_id, amount: "fixed(100)", start_date: 20454, end_date: null, ...s, period: "monthly", currency: "", event_id: null, ...more }),
  billEnd: (id: string, bill_id: string, date: number, more: Row = {}): Row => ({ id, bill_id, date, event_id: null, ...s, ...more }),
  round: (id: string, account_id: string, more: Row = {}): Row => ({ id, account_id, date: 20454, valuation: 1000000, ...ms, pre_money_shares: 1000, investment: 100000, event_id: null, ...more }),
  shareChange: (id: string, account_id: string, more: Row = {}): Row => ({ id, account_id, date: 20454, delta_shares: 10, total_price: 100, ...ms, event_id: null, cash_account_id: null, ...more }),
  startup: (account_id: string, more: Row = {}): Row => ({ account_id, tax_rate: 0.3, valuation_discount_factor: 0.5, ...more }),
  option: (id: string, account_id: string, source_account_id: string, more: Row = {}): Row => ({ id, account_id, source_account_id, shares: 10, strike_price_per_share: 1, grant_date: 20454, end_date: 22280, ...ms, ...more }),
  specialDate: (id: string, date: string, more: Row = {}): Row => ({ id, name: `Day ${id}`, date, color: null, ...more }),
  yearly: (id: string, more: Row = {}): Row => ({ id, amount: 76200, valid_from: 20089, ...s, prisbasbelopp: 57300, schablon_ranta: 0.0125, isk_fribelopp: 150000, ...more }),
  setting: (key: string, value: string): Row => ({ key, value }),
};

/**
 * A household with a little of everything, for tests that only need something
 * to import: 33 rows, and a latest balance of 12 500.5 + 150 000 - 2 000 000.
 */
export function household(): Tables {
  return {
    account_type: [row.accountType("type-savings-01")],
    transfer_template_category: [row.category("category-housing-0123456789abcde")],
    event: [row.event("event-apartment", 21244)],
    account: [
      row.account("acc-checking-01", { name: "Checking", type_id: "type-savings-01" }),
      row.account("acc-savings-002", { name: "Savings", type_id: "type-savings-01", is_isk: 1 }),
      row.account("acc-mortgage-03", { name: "Mortgage", event_id: "event-apartment" }),
      row.account("acc-startup-004", { name: "Shares" }),
    ],
    account_snapshot: [
      row.snapshot("acc-checking-01", 20454, "fixed(10000)"),
      row.snapshot("acc-checking-01", 20485, "fixed(12500.5)"),
      row.snapshot("acc-savings-002", 20454, "uniform(100000,200000)"),
      row.snapshot("acc-mortgage-03", 20485, "fixed(-2000000)"),
    ],
    growth_model: [row.growth("growth-savings-0123456789abcdef0", "acc-savings-002", { model_type: "lognormal", annual_growth_rate: "normal(0.07,0.015)", annual_volatility: "fixed(0.16)" })],
    transfer_template: [
      row.transfer("transfer-rent-0123456789abcdef01", { name: "Rent", from_account_id: "acc-checking-01", budget_category_id: "category-housing-0123456789abcde" }),
      row.transfer("transfer-deposit-0123456789abcde", { name: "Deposit", from_account_id: "acc-savings-002", event_id: "event-apartment", start_date: 20, recurrence: "1970-01-21" }),
    ],
    transfer_template_end: [row.transferEnd("end-rent-0123456789abcdef0123456", "transfer-rent-0123456789abcdef01", 22280)],
    salary: [row.salary("salary-acme-0123456789abcdef0123", { name: "Acme", to_account_id: "acc-checking-01" })],
    salary_amount: [row.salaryAmount("amount-acme-0123456789abcdef0123", "salary-acme-0123456789abcdef0123")],
    salary_adjustment: [row.salaryAdjustment("adjust-acme-0123456789abcdef0123", "salary-acme-0123456789abcdef0123")],
    partial_parental_leave: [row.partialLeave("partial-acme-0123456789abcdef012", "salary-acme-0123456789abcdef0123")],
    full_parental_leave: [row.fullLeave("full-acme-0123456789abcdef012345", "salary-acme-0123456789abcdef0123")],
    salary_end: [row.salaryEnd("salaryend-acme-0123456789abcdef0", "salary-acme-0123456789abcdef0123", 22280)],
    bill_account: [row.billAccount("bills-home-0123456789abcdef01234", { from_account_id: "acc-checking-01" })],
    bill: [row.bill("bill-power-0123456789abcdef01234", "bills-home-0123456789abcdef01234", { name: "Power" })],
    bill_amount: [row.billAmount("billamount-power-0123456789abcde", "bill-power-0123456789abcdef01234")],
    bill_end: [row.billEnd("billend-power-0123456789abcdef01", "bill-power-0123456789abcdef01234", 22280)],
    startup_share_account: [row.startup("acc-startup-004")],
    investment_round: [row.round("round-one-0123456789abcdef012345", "acc-startup-004")],
    share_change: [row.shareChange("change-one-0123456789abcdef01234", "acc-startup-004", { cash_account_id: "acc-checking-01" })],
    startup_share_option: [row.option("option-one-0123456789abcdef01234", "acc-startup-004", "acc-checking-01")],
    special_date: [row.specialDate("day-retirement", "2040-01-01")],
    swe_yearly_params: [row.yearly("yearly-2025-0123456789abcdef0123")],
    app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "2000")],
  };
}

/** Many rows: as many accounts as asked for, each with a balance on each of some days. An account's last balance is its number times 1000, and the number of the day. */
export function large(accounts: number, days: number): Tables {
  const ids = Array.from({ length: accounts }, (_, i) => `acc-${String(i).padStart(11, "0")}`);
  return {
    account: ids.map((id) => row.account(id)),
    account_snapshot: ids.flatMap((id, a) => Array.from({ length: days }, (_, day) => row.snapshot(id, 20454 + day, `fixed(${a * 1000 + day})`))),
  };
}
