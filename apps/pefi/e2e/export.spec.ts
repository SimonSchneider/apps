import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { household } from "../web/test/made.ts";
import { importMade } from "./balances.made.ts";
import { places, signIn, synced, unique } from "./helpers.ts";

interface Saved {
  schema_version: string;
  exported_at: string;
  tables: Record<string, Record<string, unknown>[]>;
  pefi: { economy: string; rates: unknown[]; left_out_of_cashflows: string[] };
}

const NOW = new Date("2026-06-15T12:00:00");

/** Presses the row under More, and reads the file that it saves. */
async function exported(page: Page): Promise<{ name: string; path: string; file: Saved }> {
  await places(page).getByRole("link", { name: "More" }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Export in pefigo’s format/ }).click();
  const download = await saving;
  const path = await download.path();
  return { name: download.suggestedFilename(), path, file: JSON.parse(await readFile(path, "utf8")) as Saved };
}

/** A table's rows, in an order that says nothing about where they were stored. */
const rows = (file: Saved) => Object.fromEntries(Object.entries(file.tables).map(([name, table]) => [name, table.map((row) => JSON.stringify(row)).sort()]));

/** No rate server: the rates are typed by hand. */
const noRates = (page: Page) => page.route(/api\.frankfurter\.dev/, (route) => route.fulfill({ status: 404, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" }));

test("an economy is saved in pefigo's format, offline too, and the file imports into a fresh economy as the same things", async ({ page, browser }) => {
  await page.clock.setFixedTime(NOW);
  await noRates(page);
  await importMade(page, household());

  // Something made here, with what pefigo has no place for: a transfer that is left out of Cashflows, and an exchange rate.
  await page.goto("/money/transfers");
  await page.getByRole("link", { name: "Add a transfer" }).first().click();
  const sheet = page.getByRole("dialog", { name: "New transfer" });
  await sheet.getByLabel("Name", { exact: true }).fill("Pocket money");
  await sheet.getByLabel("From", { exact: true }).selectOption({ label: "Checking" });
  await sheet.getByLabel("Amount", { exact: true }).fill("250");
  await sheet.getByLabel("Amount", { exact: true }).blur();
  await sheet.getByRole("button", { name: "Add the transfer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pocket money" })).toBeVisible();
  await page.getByRole("switch", { name: /^Leave out of Cashflows/ }).check();
  await page.goto("/more/currency");
  await page.getByLabel("1 EUR costs", { exact: true }).fill("11,5");
  await page.getByLabel("1 EUR costs", { exact: true }).blur();
  await expect(page.getByText("Typed by hand. It stays until you fetch the rates.")).toBeVisible();
  await page.goto("/more/sharing");
  await page.getByLabel("Name of the economy").fill("Vårt hem");
  await page.getByLabel("Name of the economy").blur();

  // The row is next to the import, and says what the file is for. It needs no server.
  await page.context().setOffline(true);
  await places(page).getByRole("link", { name: "More" }).click();
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Vårt hem" }) });
  await expect(card.getByRole("listitem")).toHaveText([/^Sharing/, /^Economies/, /^Import from pefigo/, "Export in pefigo’s formatA copy of everything, as a file that pefi can import again"]);
  const first = await exported(page);
  await page.context().setOffline(false);
  // The economy, and the day on this device.
  expect(first.name).toBe("pefi-vart-hem-2026-06-15.json");
  await expect(page.getByRole("status").filter({ hasText: "Saved as pefi-vart-hem-2026-06-15.json." })).toBeVisible();
  expect(first.file.tables["account"]!.map((a) => a["name"]).sort()).toEqual(["Checking", "Mortgage", "Savings", "Shares"]);
  const made = first.file.tables["transfer_template"]!.find((t) => t["name"] === "Pocket money")!;
  expect(made["id"]).toMatch(/^pefi-[A-Za-z0-9_-]{22}$/);
  expect(made["from_account_id"]).toBe("acc-checking-01");
  expect(first.file.pefi.rates).toEqual([{ currency: "EUR", rate: 11.5, date: "" }]);
  expect(first.file.pefi.left_out_of_cashflows).toEqual([made["id"]]);

  // A device that has nothing: the file is all it gets.
  const other = await (await browser.newContext()).newPage();
  await other.clock.setFixedTime(new Date(NOW.getTime() + 5 * 60_000));
  await noRates(other);
  await other.goto("/");
  await other.getByRole("link", { name: "Import from pefigo" }).click();
  await other.getByLabel("Export of pefigo").setInputFiles(first.path);
  await expect(other.getByRole("heading", { name: "What importing it does" })).toBeVisible();
  await expect(other.getByRole("row", { name: /^Transfers/ }).getByRole("cell")).toHaveText(["3", "+3", "–", "–"]);
  await expect(other.getByRole("row", { name: /^Exchange rates/ }).getByRole("cell")).toHaveText(["1", "+1", "–", "–"]);
  // Nothing that was made here is refused.
  await expect(other.getByText("What can’t come over as it is")).toHaveCount(0);
  await other.getByRole("button", { name: "Import", exact: true }).click();
  await expect(other.getByText("Everything in the file is here")).toBeVisible();

  // The same things: on the screens, and in the file that this economy saves in its turn.
  await other.goto("/money/transfers");
  await other.getByRole("link", { name: /Pocket money/ }).click();
  await expect(other.getByRole("heading", { level: 1, name: "Pocket money" })).toBeVisible();
  await expect(other.getByRole("switch", { name: /^Leave out of Cashflows/ })).toBeChecked();
  await expect(other.getByLabel("From", { exact: true }).locator("option:checked")).toHaveText("Checking");
  await other.goto("/more/currency");
  await expect(other.getByLabel("1 EUR costs", { exact: true })).toHaveValue("11,5");
  const second = await exported(other);
  expect(second.name).toBe("pefi-my-economy-2026-06-15.json");
  expect(rows(second.file)).toEqual(rows(first.file));
  expect(second.file.tables["transfer_template"]!.map((t) => t["id"])).toEqual(first.file.tables["transfer_template"]!.map((t) => t["id"]));
  expect([second.file.schema_version, second.file.pefi.rates, second.file.pefi.left_out_of_cashflows]).toEqual([first.file.schema_version, first.file.pefi.rates, first.file.pefi.left_out_of_cashflows]);
  expect(second.file.pefi.economy).not.toBe(first.file.pefi.economy);

  // Its own file is nothing new to the economy that saved it.
  await page.goto("/more/import");
  await page.getByLabel("Export of pefigo").setInputFiles(first.path);
  await expect(page.getByText("Nothing: everything in this file is here already.")).toBeVisible();
});

test("someone who may only look can save the file, and can't import", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  await importMade(anna, household());
  await synced(anna);
  await anna.goto("/more/sharing");
  await anna.getByLabel("Name of the economy").fill("Home");
  await anna.getByLabel("Name of the economy").blur();
  await anna.getByLabel("Access for the invited").selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();
  const bert = await signIn(browser, unique("Bert"), new URL(link).pathname);
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  const { name, file } = await exported(bert);
  expect(name).toMatch(/^pefi-home-\d{4}-\d\d-\d\d\.json$/);
  expect(file.tables["account"]!.map((a) => a["name"]).sort()).toEqual(["Checking", "Mortgage", "Savings", "Shares"]);
  await expect(bert.getByRole("link", { name: /^Import from pefigo/ })).toHaveCount(0);
});
