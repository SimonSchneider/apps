// What the browser tests of Balances and of the accounts start from. Nothing here is anyone's data.
import type { Page } from "@playwright/test";
import { row, type Tables } from "../web/test/made.ts";
import { startFrom } from "./helpers.ts";

/** A made-up household: two accounts for every day and a loan, with balances of January and February 2026. */
export function made(): Tables {
  return {
    account_type: [row.accountType("type-everyday-1", { name: "Everyday", color: "#2f6fd0" }), row.accountType("type-loans-0002", { name: "Loans", color: "#c8502c" })],
    account: [
      row.account("acc-checking-01", { name: "Checking", type_id: "type-everyday-1" }),
      row.account("acc-savings-002", { name: "Savings", type_id: "type-everyday-1" }),
      row.account("acc-mortgage-03", { name: "Mortgage", type_id: "type-loans-0002" }),
    ],
    account_snapshot: [
      row.snapshot("acc-checking-01", 20454, "fixed(10000)"),
      row.snapshot("acc-checking-01", 20485, "fixed(12500.5)"),
      row.snapshot("acc-savings-002", 20454, "fixed(100000)"),
      row.snapshot("acc-mortgage-03", 20454, "fixed(-2010000)"),
      row.snapshot("acc-mortgage-03", 20485, "fixed(-2000000)"),
    ],
  };
}

/** Starts a device from a made-up household: it is the economy that is open. */
export const openMade = (page: Page, tables: Tables = made()): Promise<void> => startFrom(page, tables);
