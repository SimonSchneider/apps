// The file that an economy is saved as, and opened from. Nothing here is anyone's data.
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { file as fileOf, household } from "../web/test/made.ts";
import { savedOf } from "../web/test/pefigo.ts";
import { openMade } from "./balances.made.ts";
import { places, written } from "./helpers.ts";
import { has } from "./reference.ts";

interface Saved {
  entities: { id: string; type: string; scope: string; fields: Record<string, unknown> }[];
}

const NOW = new Date("2026-06-15T12:00:00");

/** Presses the row under More, and reads the file that it saves. */
async function saved(page: Page): Promise<{ name: string; path: string; file: Saved }> {
  await places(page).getByRole("link", { name: "More" }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Save as a file/ }).click();
  const download = await saving;
  const path = await download.path();
  return { name: download.suggestedFilename(), path, file: JSON.parse(await readFile(path, "utf8")) as Saved };
}

/** What a file says, whatever ids its entities have and whatever they refer to by id. An economy that is opened is made then. */
const said = (file: Saved) =>
  file.entities
    .map((e) => JSON.stringify([e.type, Object.entries(e.fields).filter(([name, value]) => !(e.type === "economy" && name === "createdAt") && (typeof value !== "string" || !file.entities.some((other) => other.id === value))).sort()]))
    .sort();

/** No rate server: the rates are typed by hand. */
const noRates = (page: Page) => page.route(/api\.frankfurter\.dev/, (route) => route.fulfill({ status: 404, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" }));

/** The Net Worth on the screen of the accounts. */
async function worth(page: Page): Promise<string> {
  await page.goto("/balances/accounts");
  const region = page.getByRole("region", { name: "Net worth" });
  await expect(region).toContainText(/\d/);
  return (await region.innerText()).replace(/\s+/g, " ");
}

test("an economy is saved as a file, offline too, and the file opens on another device as a new economy with the same things", async ({ page, browser }) => {
  await page.clock.setFixedTime(NOW);
  await noRates(page);
  await openMade(page, household());

  // Something made here: a transfer that is left out of Cashflows, an exchange rate, and the economy's name.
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
  const before = await worth(page);

  // The row says what the file is for. It needs no server.
  await page.context().setOffline(true);
  await places(page).getByRole("link", { name: "More" }).click();
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Vårt hem" }) });
  await expect(card.getByRole("listitem")).toHaveText([/^Economy and sharing/, /^Economies/, "Save as a fileA copy of everything in it, which opens as a new economy"]);
  const first = await saved(page);
  await page.context().setOffline(false);
  // The economy, and the day on this device.
  expect(first.name).toBe("pefi-vart-hem-2026-06-15.json");
  await expect(page.getByRole("status").filter({ hasText: "Saved as pefi-vart-hem-2026-06-15.json." })).toBeVisible();
  const names = (file: Saved, type: string) => file.entities.filter((e) => e.type === type).map((e) => e.fields["name"]).sort();
  expect(names(first.file, "economy")).toEqual(["Vårt hem"]);
  expect(names(first.file, "account")).toEqual(["Checking", "Mortgage", "Savings", "Shares"]);
  expect(first.file.entities.find((e) => e.fields["name"] === "Pocket money")!.fields).toMatchObject({ amount: "250", noCashflow: true });
  expect(first.file.entities.filter((e) => e.type === "rate").map((e) => e.fields)).toEqual([expect.objectContaining({ currency: "EUR", rate: 11.5 })]);

  // A device that has nothing: the file is all it gets.
  const other = await (await browser.newContext()).newPage();
  await other.clock.setFixedTime(new Date(NOW.getTime() + 5 * 60_000));
  await noRates(other);
  await other.goto("/");
  await other.getByLabel("Open a saved file").setInputFiles(first.path);
  await expect(other.getByRole("status").filter({ hasText: "Vårt hem is here, as a new economy." })).toBeVisible();
  await expect(other.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  // The same things: on the screens, and in the file that this economy saves in its turn.
  expect(await worth(other)).toBe(before);
  await other.goto("/money/transfers");
  await other.getByRole("link", { name: /Pocket money/ }).click();
  await expect(other.getByRole("switch", { name: /^Leave out of Cashflows/ })).toBeChecked();
  await other.goto("/more/currency");
  await expect(other.getByLabel("1 EUR costs", { exact: true })).toHaveValue(has("11,5"));
  const second = await saved(other);
  expect(said(second.file)).toEqual(said(first.file));
  // Every id is new, so nothing here is the economy on the first device.
  const ids = new Set(first.file.entities.map((e) => e.id));
  expect(second.file.entities.filter((e) => ids.has(e.id))).toEqual([]);

  // Opened once more, where the first copy is: one more economy, and the first is as it was.
  await other.goto("/more/economies");
  await other.getByLabel("Open a saved file").setInputFiles(first.path);
  await expect(other.getByRole("status").filter({ hasText: "Vårt hem is here, as a new economy." })).toBeVisible();
  await other.goto("/more/economies");
  await expect(other.getByRole("button", { name: /^Vårt hem/ })).toHaveCount(2);
  expect(await worth(other)).toBe(before);
});

test("a file that Pefi didn't save is refused, and nothing is made", async ({ page }) => {
  await page.goto("/");
  for (const text of ["not json", JSON.stringify({ schema_version: "0034_share_change_cash_account.sql", tables: {} }), JSON.stringify({ entities: [{ id: "account-0001", type: "account", scope: "x", fields: { name: "Alone" } }] })]) {
    await page.getByLabel("Open a saved file").setInputFiles({ name: "file.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await expect(page.getByRole("status").filter({ hasText: "That isn’t a file that Pefi saved." }).first()).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Start empty" })).toBeVisible();
  await expect(places(page)).toBeHidden();
});

test("an opened file is said to be here when all of it is on the device: the app can be closed that moment", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await noRates(page);
  // The app is loaded again in the moment that the message shows, as when it is closed and opened. Once: it doesn't show after that.
  await page.addInitScript(() => {
    new MutationObserver((_, watching) => {
      if (!document.body?.textContent?.includes("is here, as a new economy.")) return;
      watching.disconnect();
      sessionStorage.setItem("said", "yes");
      location.reload();
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto("/");
  const saved = savedOf(fileOf(household()));
  await page.getByLabel("Open a saved file").setInputFiles({ name: "pefi.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("said")).catch(() => null)).toBe("yes");

  // The economy is the one that is open, with everything that the file has: it was once there without its rows.
  await expect(places(page)).toBeVisible();
  await expect.poll(async () => (await written(page)).length).toBe(saved.entities.length);
  await page.goto("/balances/accounts");
  for (const name of ["Checking", "Mortgage", "Savings", "Shares"]) await expect(page.locator(".account-name", { hasText: name })).toBeVisible();
});
