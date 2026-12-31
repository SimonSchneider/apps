import type { Kind } from "../model/book.ts";

/** What each kind of thing in an economy is called where several are counted. */
export const kindNames: Record<Kind, string> = {
  accountType: "Account types",
  category: "Categories",
  account: "Accounts",
  balance: "Balances",
  growth: "Growth models",
  transfer: "Transfers",
  transferEnd: "Ends of transfers",
  salary: "Salaries",
  salaryAmount: "Salary amounts",
  salaryAdjustment: "Salary adjustments",
  partialLeave: "Parental leave while working",
  fullLeave: "Parental leave without salary",
  salaryEnd: "Ends of salaries",
  billAccount: "Bill accounts",
  bill: "Bills",
  billAmount: "Bill amounts",
  billEnd: "Ends of bills",
  round: "Investment rounds",
  shareChange: "Share changes",
  option: "Options",
  event: "Events",
  specialDate: "Special dates",
  rate: "Exchange rates",
  yearlyParams: "Yearly parameters",
};
