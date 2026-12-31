// What the browser tests of Balances and of the accounts start from. Nothing here is anyone's data.
import { expect, type Page } from "@playwright/test";
import { row, type Tables } from "../web/test/made.ts";
import { chooseExport } from "./helpers.ts";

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

/** Imports a made-up export on a device, which makes the economy and opens it. */
export async function importMade(page: Page, tables: Tables = made()): Promise<void> {
  await page.goto("/");
  await page.getByRole("link", { name: "Import from pefigo" }).click();
  await chooseExport(page, tables);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();
}
