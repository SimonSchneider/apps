import { expect, test, type Page } from "@playwright/test";
import { amount } from "../web/src/ui/format.ts";
import { row as made } from "../web/test/made.ts";
import { openMade, made as household } from "./balances.made.ts";
import { openFile, places, sizes, written } from "./helpers.ts";
import { reference } from "./reference.ts";

/** Figures are grouped with spaces that don't break, which nobody types in a test. */
const has = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s"));

const accounts = (page: Page) => page.goto("/balances/accounts");
const row = (page: Page, name: string) => page.getByRole("link", { name: new RegExp(`^${name}`) });
const worth = (page: Page) => page.getByRole("region", { name: "Net worth" });

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("an account is added, given a balance and a growth model, deleted and brought back", async ({ page }) => {
      await openMade(page);
      await places(page).getByRole("link", { name: "Balances" }).click();
      await page.getByRole("navigation", { name: "Balances" }).getByRole("link", { name: "Accounts" }).click();
      // The Net Worth, with what is above zero as Assets and the loan as Liabilities, and the accounts by type.
      await expect(worth(page)).toContainText(has(amount(12500.5 + 100000 - 2000000)));
      await expect(worth(page).getByRole("definition")).toHaveText([has(amount(112500.5)), has(amount(2000000))]);
      await expect(page.getByRole("region", { name: "Everyday" }).getByRole("link")).toHaveText([/^Checking/, /^Savings/]);
      await expect(row(page, "Mortgage")).toContainText(has(amount(-2000000)));

      await page.getByRole("link", { name: "Add an account" }).click();
      const sheet = page.getByRole("dialog", { name: "New account" });
      // It needs a name.
      await expect(sheet.getByRole("button", { name: "Add the account" })).toBeDisabled();
      await sheet.getByLabel("Name").fill("Holiday fund");
      await sheet.getByLabel("Account type").selectOption({ label: "Everyday" });
      await sheet.getByRole("button", { name: "Add the account" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Holiday fund" })).toBeVisible();
      await expect(page.getByText("No balance yet.").first()).toBeVisible();

      await page.getByRole("button", { name: "Add a balance" }).click();
      const balance = page.getByRole("dialog", { name: "New balance of Holiday fund" });
      await balance.getByLabel("Balance", { exact: true }).fill("5000");
      await balance.getByRole("button", { name: "Record it" }).click();
      await expect(page.getByRole("region", { name: "Now" })).toContainText(has(amount(5000)));

      await page.getByRole("button", { name: "Add a growth model" }).click();
      await page.getByLabel("Rate a year", { exact: true }).fill("3,5");
      await page.getByLabel("Rate a year", { exact: true }).blur();
      const models = page.getByRole("list", { name: "Growth models" });
      await expect(models.getByRole("listitem")).toHaveCount(1);
      await expect(models).toContainText(has("Fixed 3,5 %"));
      await expect(models).toContainText("Applies today");
      await expect(page.getByRole("region", { name: "Now" })).toContainText(has("grows by 3,5 % a year"));
      // pefigo's check: an end is after the start. What isn't, isn't saved: it stays as it was typed, with the reason under the field.
      const edits = (await written(page)).length;
      await page.getByLabel("Until", { exact: true }).fill("2020-01-01");
      await page.getByLabel("Until", { exact: true }).blur();
      await expect(models.getByRole("alert")).toContainText("The end has to be after the start");
      await expect(page.getByLabel("Until", { exact: true })).toHaveValue("2020-01-01");
      await expect(page.getByLabel("Until", { exact: true })).toHaveAttribute("aria-invalid", "true");
      expect((await written(page)).length).toBe(edits);
      // An end that is after it is taken, and the reason goes.
      await page.getByLabel("Until", { exact: true }).fill("2040-01-01");
      await page.getByLabel("Until", { exact: true }).blur();
      await expect(models.getByRole("alert")).toBeHidden();
      await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "growth", fields: { end: "2040-01-01" } });
      // Nor can the start be moved past the end.
      await page.getByLabel("From", { exact: true }).fill("2041-06-01");
      await expect(models.getByRole("alert")).toContainText("The end has to be after the start");
      await page.getByLabel("From", { exact: true }).fill("2026-01-01");
      await expect(models.getByRole("alert")).toBeHidden();
      await page.getByRole("button", { name: "Until: no date" }).click();
      await expect(page.getByLabel("Until", { exact: true })).toHaveValue("");
      // A lognormal one has a volatility, and its rate may be uncertain.
      await page.getByLabel("How it grows").selectOption("lognormal");
      await page.getByLabel("Volatility a year", { exact: true }).fill("15");
      await page.getByLabel("Volatility a year", { exact: true }).blur();
      await page.getByLabel("Rate a year", { exact: true }).fill("normal(7; 1,5)");
      await page.getByLabel("Rate a year", { exact: true }).blur();
      await expect(models).toContainText(has("Lognormal about 7 %, volatility 15 %"));

      await page.getByRole("link", { name: "Back" }).click();
      await expect(row(page, "Holiday fund")).toContainText(has(amount(5000)));
      await expect(row(page, "Holiday fund")).toContainText(has("about 7 % a year"));
      await expect(worth(page)).toContainText(has(amount(12500.5 + 100000 + 5000 - 2000000)));

      // Deleting takes its balance and its growth model along, and one Undo brings all of it back.
      await row(page, "Holiday fund").click();
      await page.getByRole("button", { name: "Delete the account" }).click();
      await expect(page.getByText(/^Holiday fund is deleted, with /)).toBeVisible();
      await expect(row(page, "Holiday fund")).toBeHidden();
      await expect(worth(page)).toContainText(has(amount(12500.5 + 100000 - 2000000)));
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(row(page, "Holiday fund")).toContainText(has(amount(5000)));
      await row(page, "Holiday fund").click();
      await expect(page.getByRole("list", { name: "Growth models" }).getByRole("listitem")).toHaveCount(1);
      await expect(page.getByRole("list", { name: "Balances" }).getByRole("listitem")).toHaveCount(1);
    });
  });
}

test("an account’s page changes what it is, and says what can’t be saved next to the field", async ({ page }) => {
  await openMade(page);
  await accounts(page);
  await row(page, "Savings").click();
  // A name is needed: an empty one isn't saved.
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByLabel("Name", { exact: true }).blur();
  await expect(page.getByText("This can’t be empty.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Buffer");
  await page.getByLabel("Name", { exact: true }).blur();
  await expect(page.getByRole("heading", { level: 1, name: "Buffer" })).toBeVisible();

  await page.getByRole("switch", { name: /^ISK/ }).check();
  await page.getByLabel("Upper limit", { exact: true }).fill("250 000");
  await page.getByLabel("Upper limit", { exact: true }).blur();
  // Paying the growth out needs days, and may then go to another account.
  const paysOut = page.getByLabel("Pays its growth out", { exact: true });
  await expect(paysOut).toHaveValue("never");
  await expect(page.getByLabel("Pays out to")).toBeHidden();
  await paysOut.selectOption("yearly");
  await page.getByLabel("Pays its growth out: month").selectOption("12");
  await page.getByLabel("Pays its growth out: day").selectOption("31");
  await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "account", fields: { payoutPattern: "*-12-31" } });
  await page.getByLabel("Pays out to").selectOption({ label: "Checking" });
  // Never takes the account it paid to with it, in one edit.
  await paysOut.selectOption("never");
  await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "account", fields: { payoutPattern: "", payoutTo: null } });
  await expect(page.getByLabel("Pays out to")).toBeHidden();
  await paysOut.selectOption("monthly");
  await expect(page.getByLabel("Pays out to")).toHaveValue("");
  await page.getByLabel("Pays out to").selectOption({ label: "Checking" });
  await page.getByLabel("Account type").selectOption({ label: "Loans" });

  // Its balances are listed, and one is changed where it stands.
  const balances = page.getByRole("list", { name: "Balances" });
  await expect(balances.getByRole("listitem")).toHaveCount(1);
  await balances.getByRole("button", { name: /1 Jan 2026/ }).click();
  await page.getByLabel("Balance", { exact: true }).fill("101 000");
  await page.getByLabel("Balance", { exact: true }).blur();
  await expect(page.getByRole("region", { name: "Now" })).toContainText(has(amount(101000)));
  // A number that the server has no room for is refused by the field itself.
  await page.getByLabel("Balance", { exact: true }).fill("1e200");
  await page.getByLabel("Balance", { exact: true }).blur();
  await expect(balances.getByRole("alert")).toHaveText("That number is too long to keep.");
  await page.getByLabel("Balance", { exact: true }).fill("101 000");
  await page.getByLabel("Balance", { exact: true }).blur();
  await expect(balances.getByRole("alert")).toBeHidden();
  // Another balance can't be moved onto its day.
  await page.getByRole("button", { name: "Add a balance" }).click();
  const sheet = page.getByRole("dialog", { name: "New balance of Buffer" });
  await sheet.getByLabel("Day").fill("2026-01-01");
  await sheet.getByLabel("Balance", { exact: true }).fill("5");
  await expect(sheet.getByRole("alert")).toContainText("There is already a balance on");
  await expect(sheet.getByRole("button", { name: "Record it" })).toBeDisabled();
  await sheet.getByLabel("Day").fill("2026-03-01");
  await sheet.getByRole("button", { name: "Record it" }).click();
  await expect(balances.getByRole("listitem")).toHaveCount(2);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Buffer" })).toBeVisible();
  await expect(page.getByRole("switch", { name: /^ISK/ })).toBeChecked();
  await expect(page.getByLabel("Upper limit", { exact: true })).toHaveValue(has("250 000"));
  await expect(page.getByLabel("Pays out to")).toHaveValue(/.+/);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("region", { name: "Loans" }).getByRole("link")).toHaveText([/^Buffer/, /^Mortgage/]);
  // What uses an account is on its page.
  await row(page, "Checking").click();
  await expect(page.getByRole("list", { name: "Used by" })).toContainText("Buffer");
  await expect(page.getByRole("list", { name: "Used by" })).toContainText("pays its growth out to here");
  // From one account to another, Back leads up to all of them, and only the browser's own way back goes through each.
  await page.getByRole("list", { name: "Used by" }).getByRole("link", { name: "Buffer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Buffer" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Checking" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: "Buffer" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL("/balances/accounts");
  await expect(row(page, "Checking")).toBeVisible();
});

test("an uncertain balance in an account’s history keeps its ≈ with its amount", async ({ page }) => {
  const tables = household();
  await openMade(page, { ...tables, account_snapshot: [...tables.account_snapshot!, made.snapshot("acc-savings-002", 20485, "uniform(100000,200000)")] });
  await accounts(page);
  await row(page, "Savings").click();
  const latest = page.getByRole("list", { name: "Balances" }).getByRole("listitem").first().locator(".edit-summary");
  await expect(latest).toContainText("150 000 kr");
  // A space that doesn't break, so that the sign is never on a line of its own above the amount.
  expect(await latest.textContent()).toContain(`≈\u00a0${amount(150000)}`);
});

test("a Startup Share account has its own settings, and no balances", async ({ page }) => {
  await openMade(page);
  await accounts(page);
  await page.getByRole("link", { name: "Add an account" }).click();
  const sheet = page.getByRole("dialog", { name: "New account" });
  await sheet.getByLabel("Name").fill("Shares in Acme");
  await sheet.getByLabel("What it holds").selectOption("shares");
  await sheet.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Shares in Acme" })).toBeVisible();
  // pefigo's defaults, and its check that they are within 0 and 100 %.
  await expect(page.getByLabel("Tax rate", { exact: true })).toHaveValue("15");
  await expect(page.getByLabel("Valuation discount", { exact: true })).toHaveValue("50");
  const edits = (await written(page)).length;
  await page.getByLabel("Tax rate", { exact: true }).fill("150");
  await page.getByLabel("Tax rate", { exact: true }).blur();
  await expect(page.getByText("Tax rate 150% is not within 0–100%.")).toBeVisible();
  // It stays as it was typed, and nothing is stored.
  await expect(page.getByLabel("Tax rate", { exact: true })).toHaveValue("150");
  expect((await written(page)).length).toBe(edits);
  await page.getByLabel("Tax rate", { exact: true }).fill("30");
  await page.getByLabel("Tax rate", { exact: true }).blur();
  await expect(page.getByLabel("Tax rate", { exact: true })).toHaveValue("30");
  // Left empty, it is the default again.
  await page.getByLabel("Tax rate", { exact: true }).fill("");
  await page.getByLabel("Tax rate", { exact: true }).blur();
  await expect(page.getByLabel("Tax rate", { exact: true })).toHaveValue("15");
  await expect(page.getByRole("heading", { name: "Rounds, shares and options" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a balance" })).toBeHidden();
  // It takes no balance in the check-in, and has no column in the table.
  await page.goto("/balances");
  await expect(page.getByLabel(/^Checking, balance on /)).toBeVisible();
  await expect(page.getByLabel(/^Shares in Acme, balance on /)).toBeHidden();
  await page.goto("/balances/table");
  await expect(page.getByRole("columnheader", { name: "Checking" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Shares in Acme" })).toBeHidden();
});

test("a growth model of an Event that isn’t planned never applies today, and says what it waits for", async ({ page }) => {
  // Two growth models of one account: the stored plan's, and a higher one from the day of an Event that isn't planned, which was a year ago.
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12));
  await openMade(page, {
    ...household(),
    event: [made.event("event-cabin-01", 20454, { name: "The cabin", planned: false })],
    growth_model: [
      made.growth("growth-plain-0001", "acc-savings-002", { annual_growth_rate: "fixed(0.02)", start_date: 20089 }),
      made.growth("growth-cabin-0002", "acc-savings-002", { annual_growth_rate: "fixed(0.09)", start_date: 0, event_id: "event-cabin-01" }),
    ],
  });
  await accounts(page);
  await row(page, "Savings").click();
  const models = page.getByRole("list", { name: "Growth models" }).getByRole("listitem");
  await expect(models).toHaveCount(2);
  // By its days the Event's one would apply today. The Baseline leaves it out, so the other one does.
  await expect(models.nth(0)).toContainText(has("Fixed 2 %"));
  await expect(models.nth(0)).toContainText("Applies today");
  await expect(models.nth(1)).toContainText(has("Fixed 9 %"));
  await expect(models.nth(1)).toContainText("Only if The cabin happens");
  await expect(models.nth(1)).not.toContainText("Applies today");
  await expect(page.getByRole("region", { name: "Now" })).toContainText(has("grows by 2 % a year"));
});

interface Case {
  name: string;
  today: string;
  export: { tables: { account: { id: string; name: string }[] } };
  expect: { accounts: { id: string; current_balance: number | null }[]; net_worth?: { total: number; assets: number; liabilities: number }; dashboard?: { net_worth: { total: number; assets: number; liabilities: number } } };
}

test("the accounts of a reference case hold what pefigo said", async ({ page }) => {
  // Six accounts, one of them Startup Shares that are worth what their rounds say.
  const c = reference<Case>("generated/60");
  const names = new Map(c.export.tables.account.map((a) => [a.id, a.name]));
  // The day pefigo answered on.
  await page.clock.install({ time: new Date(`${c.today}T12:00:00`) });
  await page.goto("/");
  await openFile(page, c.export);
  await accounts(page);
  const expected = c.expect.net_worth ?? c.expect.dashboard!.net_worth;
  await expect(worth(page)).toContainText(has(amount(expected.total)));
  await expect(worth(page).getByRole("definition")).toHaveText([has(amount(expected.assets)), has(amount(expected.liabilities))]);
  expect(c.expect.accounts.length).toBe(6);
  for (const account of c.expect.accounts) {
    const line = page.getByRole("link", { name: new RegExp(`^${names.get(account.id)!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
    await expect(line).toContainText(account.current_balance === null ? "–" : has(amount(account.current_balance)));
  }
});
