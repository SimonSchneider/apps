import { expect, test } from "@playwright/test";
import { household, large, row } from "../web/test/made.ts";
import { cells, chooseExport, places, signIn, startEmpty, sums, synced, unique } from "./helpers.ts";

test("an export of pefigo is shown before it is imported, and checked afterwards", async ({ page }) => {
  // From the start page, where the import also makes the economy.
  await page.goto("/");
  await page.getByRole("link", { name: "Import from pefigo" }).click();
  await chooseExport(page);
  await expect(page.getByText("pefigo-export.json")).toBeVisible();
  await expect(cells(page, "Accounts")).toHaveText(["4", "+4", "–", "–"]);
  await expect(cells(page, "Balances")).toHaveText(["4", "+4", "–", "–"]);
  await expect(cells(page, "Transfers")).toHaveText(["2", "+2", "–", "–"]);
  await expect(cells(page, "All")).toHaveText(["30", "+30", "–", "–"]);
  await expect(page.getByText("The currency and the forecast settings change too.")).toBeVisible();
  // Nothing is there until it's confirmed.
  await expect(places(page)).toBeHidden();
  await page.getByRole("button", { name: "Import", exact: true }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Imported" })).toBeVisible();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();
  await expect(cells(page, "All").first()).toHaveText("30");
  // 12 500,50 on the checking account, the middle of 100 000 and 200 000 in savings, and a mortgage of 2 000 000.
  await expect(sums(page)).toHaveText(["−1 837 499,50 kr", "−1 837 499,50 kr"]);
  await expect(page.getByText("3 accounts in the sum, 0 without a balance, 0 with one that can’t be read.")).toBeVisible();
  await expect(cells(page, "account_snapshot")).toHaveText(["4", "4"]);
  await expect(cells(page, "startup_share_account")).toHaveText(["1", "1"]);
  await expect(cells(page, "app_setting")).toHaveText(["2", "2"]);
  await expect(cells(page, "All").last()).toHaveText("33");
  await expect(places(page)).toBeVisible();

  // The summary is still there after loading the page again.
  await page.reload();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();

  // Importing the same file again changes nothing.
  await page.getByRole("button", { name: "Import another file" }).click();
  await chooseExport(page);
  await expect(page.getByText("Nothing: everything in this file is here already.")).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Nothing changed: everything in the file was here already.")).toBeVisible();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();
  await expect(cells(page, "All").last()).toHaveText("33");
  await page.getByRole("link", { name: "Go to the overview" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
});

test("a newer export says what it adds, changes and removes", async ({ page }) => {
  await startEmpty(page);
  await page.goto("/more/import");
  await chooseExport(page);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();

  const tables = household();
  tables["account"]![0]!["name"] = "Everyday";
  tables["account_snapshot"]!.push(row.snapshot("acc-checking-01", 20514, "fixed(9000)"));
  tables["special_date"] = [];
  await page.getByRole("button", { name: "Import another file" }).click();
  await chooseExport(page, tables, "2026-02-01T12:00:00Z");
  await expect(cells(page, "Accounts")).toHaveText(["4", "–", "1", "–"]);
  await expect(cells(page, "Balances")).toHaveText(["5", "+1", "–", "–"]);
  await expect(cells(page, "Special dates")).toHaveText(["–", "–", "–", "−1"]);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();
  await expect(sums(page)).toHaveText(["−1 841 000,00 kr", "−1 841 000,00 kr"]);

  // The older one again: it is said to be older, and replaces nothing.
  await page.getByRole("button", { name: "Import another file" }).click();
  await chooseExport(page);
  await expect(page.getByText(/This economy already has an export from 1\sFeb\s2026, .* which is newer than this file/)).toBeVisible();
  await expect(page.getByText("Nothing: where the file says something else, what is here is newer.")).toBeVisible();
  // The account's name and the special date, which pefigo no longer had.
  await expect(page.getByText(/^2 values stay as they are here/)).toBeVisible();
});

test("a file that is no export of pefigo is refused, and one with odd rows says which", async ({ page }) => {
  await startEmpty(page);
  await page.goto("/more/import");
  const choose = (name: string, contents: string) => page.getByLabel("Export of pefigo").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(contents) });
  await choose("notes.txt", "not an export");
  await expect(page.getByRole("alert")).toHaveText("This isn’t an export of pefigo: it isn’t a JSON file.");
  await choose("backup.json", JSON.stringify({ app: "pefi", version: 1, entities: [] }));
  await expect(page.getByRole("alert")).toHaveText("This isn’t an export of pefigo: it doesn’t say which schema it has.");
  await choose("old.json", JSON.stringify({ schema_version: "0033_account_event.sql", exported_at: "2025-01-01T12:00:00Z", tables: {} }));
  await expect(page.getByRole("alert")).toContainText("older than 0034_share_change_cash_account.sql");

  const tables = household();
  tables["account"]![0]!["type_id"] = "type-that-is-gone";
  await chooseExport(page, tables);
  await expect(page.getByRole("heading", { name: "What can’t come over as it is" })).toBeVisible();
  await expect(page.getByText("account.type_id refers to a row of account_type that isn’t in the file")).toBeVisible();
});

test("an import reaches the server whole, and another device has all of it", async ({ browser }) => {
  const name = unique("Anna");
  const anna = await signIn(browser, name);
  await anna.goto("/");
  await anna.getByRole("link", { name: "Import from pefigo" }).click();
  await chooseExport(anna);
  await anna.getByRole("button", { name: "Import", exact: true }).click();
  await expect(anna.getByText("Everything in the file is here")).toBeVisible();
  await synced(anna);

  // The same file on another device: the server has given it every value, so there is nothing left to do.
  const phone = await signIn(browser, name);
  await phone.goto("/more");
  await expect(phone.getByRole("heading", { name: "My economy" })).toBeVisible();
  await phone.getByRole("link", { name: /^Import from pefigo/ }).click();
  await chooseExport(phone);
  await expect(phone.getByText("Nothing: everything in this file is here already.")).toBeVisible();
  await phone.getByRole("button", { name: "Import", exact: true }).click();
  await expect(phone.getByText("Everything in the file is here")).toBeVisible();
  await expect(sums(phone)).toHaveText(["−1 837 499,50 kr", "−1 837 499,50 kr"]);
});

test("a large export goes to the server in parts, and comes back whole", async ({ browser }) => {
  const name = unique("Anna");
  const anna = await signIn(browser, name);
  await anna.goto("/");
  await anna.getByRole("link", { name: "Import from pefigo" }).click();
  // 50 accounts with 50 balances each: 2 550 rows, and one edit more for the economy.
  await chooseExport(anna, large(50, 50));
  await expect(cells(anna, "All")).toHaveText(["2 550", "+2 550", "–", "–"]);
  await anna.getByRole("button", { name: "Import", exact: true }).click();
  await expect(anna.getByText("Everything in the file is here")).toBeVisible();
  // The last balance of account n is n times 1000 and 49: 1 225 000 and 2 450 together.
  await expect(sums(anna)).toHaveText(["1 227 450,00 kr", "1 227 450,00 kr"]);
  // 200 edits at a time, which takes a while.
  await expect(() => synced(anna)).toPass({ timeout: 60_000 });

  const phone = await signIn(browser, name);
  await phone.goto("/more");
  await phone.getByRole("link", { name: /^Import from pefigo/ }).click();
  await chooseExport(phone, large(50, 50));
  // What is left to do goes down as the rest arrives from the server.
  await expect(phone.getByText("Nothing: everything in this file is here already.")).toBeVisible({ timeout: 60_000 });
});
