import { expect, test, type Locator, type Page } from "@playwright/test";
import { amount, num } from "../web/src/ui/format.ts";
import { household } from "../web/test/made.ts";
import { openMade } from "./balances.made.ts";
import { lastWritten, places, signIn, sizes, startEmpty, synced, unique, written } from "./helpers.ts";
import { has, openCase, reference } from "./reference.ts";

const now = (page: Page) => page.getByRole("region", { name: "Now" });
const list = (page: Page, name: string) => page.getByRole("list", { name }).getByRole("listitem");
/** The summary's numbers, by what each is. */
const fact = (page: Page, name: string | RegExp) =>
  now(page)
    .getByRole("term")
    .filter({ hasText: typeof name === "string" ? new RegExp(`^${name.replace(/ /g, "\\s")}$`) : name })
    .locator("+ dd");

/** Opens a row of a list, unless it is open: a row that was just added is. */
async function open(row: Locator): Promise<void> {
  const head = row.getByRole("button").first();
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
}

async function openAccount(page: Page, name: string): Promise<void> {
  await page.goto("/balances/accounts");
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function type(scope: Locator, label: string, text: string): Promise<void> {
  await scope.getByLabel(label, { exact: true }).fill(text);
  await scope.getByLabel(label, { exact: true }).blur();
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("a Startup Share account of a reference case shows pefigo's summary, and its rounds, share changes and options", async ({ page }) => {
      // Two Startup Share accounts. One has three rounds, one of them in an unplanned Event, a share change in another, and two options.
      const c = reference("generated/73");
      await openCase(page, c);
      const accounts = c.export.tables["account"] as { id: string; name: string }[];
      const kinds = new Set<boolean>();
      for (const expected of c.expect.startup_shares) {
        const name = accounts.find((a) => a.id === expected.account_id)!.name;
        await openAccount(page, name);
        // pefigo's three numbers, and the balance they come to. The headline above them is the account's balance in pefigo's list,
        // which for an account that has a Snapshot too is that one.
        await expect(fact(page, "Shares owned")).toHaveText(has(num(expected.shares_owned)));
        await expect(fact(page, "Shares in total")).toHaveText(has(num(expected.total_shares)));
        await expect(fact(page, "Average price per share")).toHaveText(expected.avg_purchase_price_per_share.toFixed(10).replace(".", ","));
        // The Default Currency of the case is pounds.
        await expect(fact(page, /^After .* tax on the gain$/)).toHaveText(has(amount(expected.balance!, "GBP")));
        // The headline is in pounds too, and says which of the two it is.
        const now = page.getByRole("region", { name: "Now", exact: true });
        const balance = c.expect.accounts.find((a: { id: string }) => a.id === expected.account_id).current_balance;
        const recorded = c.export.tables["account_snapshot"]!.some((snapshot) => snapshot.account_id === expected.account_id);
        await expect(now.locator(".figure")).toHaveText(has(amount(balance, "GBP")));
        await expect(now.getByRole("heading")).toHaveText(recorded ? "Latest balance" : "Worth today");
        await expect(now.locator(".hint")).toContainText(recorded ? /^On \d+\s\w+\s\d{4} · a recorded balance, which counts instead of the rounds/ : /^By the round of \d+\s\w+\s\d{4}/);
        kinds.add(recorded);
      }
      // One of each.
      expect(kinds.size).toBe(2);

      // The last of them: 4 800 shares that cost 400 each, valued by the round of July 2025.
      expect(c.expect.startup_shares[1]!.shares_owned).toBe(4800);
      await expect(fact(page, "Price per share after the round")).toHaveText(has("166,89 £"));
      await expect(fact(page, "Average price per share")).toHaveText("400,0000000000");
      await expect(page.getByRole("heading", { name: "What it was worth" })).toBeVisible();

      // Latest first. The one of an Event that isn't planned values nothing yet.
      const rounds = list(page, "Investment rounds");
      await expect(rounds).toHaveCount(3);
      await expect(rounds.nth(0)).toContainText(has("237 984 400 £ after it"));
      await expect(rounds.nth(0)).toContainText(has("11 Jan 2029"));
      await expect(rounds.nth(0)).toContainText("Only if Bilköp happens");
      await expect(rounds.nth(1)).toContainText(has("5 Jul 2025166,89 £ a share272 448 368 £ after it"));
      await expect(rounds.nth(1)).toContainText("Values it today");
      await expect(rounds.nth(2)).toContainText(has("270 719 108 £ after it"));
      await expect(rounds.nth(2)).toContainText("Earlier");

      // In the order they apply in. The one in the Event Barn is 1 835 days after it.
      const changes = list(page, "Share changes");
      await expect(changes).toHaveCount(3);
      await expect(changes.nth(0)).toContainText(has("10 Feb 2023+2 100 sharesfor 840 000 £"));
      await expect(changes.nth(1)).toContainText(has("21 Sep 2024+2 700 sharesfor 1 080 000 £"));
      await expect(changes.nth(2)).toContainText(has("9 Dec 2031−2 100 sharesfor 211 200 £"));
      await expect(changes.nth(2)).toContainText("Only if Barn happens");
      await changes.nth(2).getByRole("button").first().click();
      await expect(changes.nth(2).getByText(/9\sDec\s2031, 1\s?835\sdays after Barn/)).toBeVisible();
      await expect(changes.nth(2).getByLabel("Cash account")).toHaveValue(/.+/);
      await expect(changes.nth(2).getByLabel("Cash account").locator("option:checked")).toHaveText("Pension");

      const options = list(page, "Options");
      await expect(options).toHaveCount(2);
      await expect(options.nth(0)).toContainText(has("Used on 2 Jun 2025, paid from Kreditkort800 sharesat 0,00 £"));
      await expect(options.nth(1)).toContainText(has("Used on 19 Aug 2030, paid from Bolån7 300 sharesat 100,00 £"));

      // The Events' pages list the round and the share change, and lead here.
      await page.goto("/future");
      await page.getByRole("link", { name: /^Bilköp/ }).click();
      const entry = page.getByRole("region", { name: "Startup shares", exact: true }).getByRole("listitem");
      await expect(entry).toContainText([has("Aktier i ProvbolagetInvestment round, of an account in the BaselineOn 11 Jan 2029 (+395 days)")]);
      await entry.getByRole("link").click();
      await expect(page.getByRole("heading", { level: 1, name: "Aktier i Provbolaget" })).toBeVisible();
    });
  });
}

test("a Startup Share account is made and filled in from a phone: a round, share changes, one of them in an Event, and an option", async ({ page }) => {
  test.setTimeout(90_000);
  await startEmpty(page);
  // Somewhere to pay from, and an Event that may happen.
  await page.goto("/balances/accounts/new");
  let sheet = page.getByRole("dialog", { name: "New account" });
  await sheet.getByLabel("Name").fill("Checking");
  await sheet.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Checking" })).toBeVisible();
  await page.goto("/future/events/new");
  sheet = page.getByRole("dialog", { name: "New Event" });
  await sheet.getByLabel("Name").fill("Exit");
  await sheet.getByLabel("Date", { exact: true }).fill("2028-06-01");
  await sheet.getByRole("switch", { name: /^Planned/ }).uncheck();
  await sheet.getByRole("button", { name: "Add the Event" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Exit" })).toBeVisible();

  await places(page).getByRole("link", { name: "Balances" }).click();
  await page.getByRole("navigation", { name: "Balances" }).getByRole("link", { name: "Accounts" }).click();
  await page.getByRole("link", { name: "Add an account" }).click();
  sheet = page.getByRole("dialog", { name: "New account" });
  await sheet.getByLabel("Name").fill("Shares in Lumen");
  // The list has short names, which a small phone shows whole, and says under itself what the chosen one means.
  await expect(sheet).toContainText("With balances that you record.");
  await sheet.getByLabel("What it holds").selectOption({ label: "Startup shares" });
  await expect(sheet).toContainText("Valued by their investment rounds, without balances.");
  await sheet.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Shares in Lumen" })).toBeVisible();
  await expect(page.getByText("No round yet. Until one values the company, the shares count as nothing.")).toBeVisible();

  // A round: 10 000 000 before it in 1 000 000 shares is 10 a share, and 2 000 000 buys 200 000 new ones.
  await page.getByRole("button", { name: "Add a round" }).click();
  sheet = page.getByRole("dialog", { name: "New investment round" });
  await type(sheet, "Date", "2025-01-10");
  await type(sheet, "Valuation before the round", "10000000");
  await type(sheet, "Shares before the round", "1000000");
  await type(sheet, "Investment", "2000000");
  await sheet.getByRole("button", { name: "Add the round" }).click();
  const rounds = list(page, "Investment rounds");
  await expect(rounds).toContainText([has("10 Jan 202510,00 kr a share12 000 000 kr after it")]);
  await expect(rounds).toContainText(["Values it today"]);
  const made = (await written(page)).at(-1)!;
  expect(made.type).toBe("round");
  expect(made.fields).toMatchObject({ date: "2025-01-10", valuation: 10000000, shares: 1000000, investment: 2000000, event: null });
  // It is saved with the time of the save, which decides between rounds of one day.
  const savedFirst = made.fields["savedAt"] as number;
  expect(savedFirst).toBeGreaterThan(Date.parse("2026-01-01"));

  // A share change: 1 000 shares for 4 000, paid from an account that isn't one of shares.
  await page.getByRole("button", { name: "Add a share change" }).click();
  sheet = page.getByRole("dialog", { name: "New share change" });
  await type(sheet, "Date", "2025-02-01");
  await type(sheet, "Shares", "1000");
  // pefigo's check: what was paid or received is never below zero.
  await type(sheet, "Total price", "-5");
  await expect(sheet.getByText(/^The total price can’t be below zero/)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Add the share change" })).toBeDisabled();
  await type(sheet, "Total price", "4000");
  // And the cash account is no Startup Share account.
  await expect(sheet.getByLabel("Cash account").getByRole("option")).toHaveText(["None", "Checking"]);
  await sheet.getByLabel("Cash account").selectOption({ label: "Checking" });
  await sheet.getByRole("button", { name: "Add the share change" }).click();
  const changes = list(page, "Share changes");
  await expect(changes).toContainText([has("1 Feb 2025+1 000 sharesfor 4 000 kr")]);

  // The summary: 1 000 shares at 10 are 10 000, counted at half, less 15 % of the gain over the 4 000 they cost.
  await expect(fact(page, "Shares owned")).toHaveText(has("1 000"));
  await expect(fact(page, "Shares in total")).toHaveText(has("1 200 000"));
  await expect(fact(page, "Price per share after the round")).toHaveText(has("10,00 kr"));
  await expect(fact(page, "The shares owned at that price")).toHaveText(has("10 000 kr"));
  await expect(fact(page, "Counted at 50 % of it")).toHaveText(has("5 000 kr"));
  await expect(fact(page, "After 15 % tax on the gain")).toHaveText(has("4 850 kr"));
  await expect(fact(page, "Average price per share")).toHaveText("4,0000000000");
  await expect(now(page).locator(".figure")).toHaveText(has("4 850 kr"));

  // A second one on the same day, which pefigo refused: 1 000 more for 6 000. They add up, in the order they were added.
  await page.getByRole("button", { name: "Add a share change" }).click();
  await type(sheet, "Date", "2025-02-01");
  await type(sheet, "Shares", "1000");
  await type(sheet, "Total price", "6000");
  await sheet.getByRole("button", { name: "Add the share change" }).click();
  await expect(changes).toContainText([has("1 Feb 2025+1 000 sharesfor 4 000 kr"), has("1 Feb 2025+1 000 sharesfor 6 000 kr")]);
  // 2 000 shares that cost 10 000, 5 each. At 10 they are 20 000, counted at half: 10 000, with no gain to tax.
  await expect(fact(page, "Shares owned")).toHaveText(has("2 000"));
  await expect(fact(page, "Average price per share")).toHaveText("5,0000000000");
  await expect(fact(page, "The shares owned at that price")).toHaveText(has("20 000 kr"));
  await expect(fact(page, "After 15 % tax on the gain")).toHaveText(has("10 000 kr"));
  await expect(now(page).locator(".figure")).toHaveText(has("10 000 kr"));

  // A sale in the Event, 30 days after it.
  await page.getByRole("button", { name: "Add a share change" }).click();
  await sheet.getByLabel("Event").selectOption({ label: "Exit (1 Jun 2028, unplanned)" });
  await type(sheet, "Date", "+30");
  await expect(sheet.getByText("1 Jul 2028, 30 days after Exit")).toBeVisible();
  await type(sheet, "Shares", "-400");
  await type(sheet, "Total price", "9000");
  await sheet.getByLabel("Cash account").selectOption({ label: "Checking" });
  await sheet.getByRole("button", { name: "Add the share change" }).click();
  await expect(changes).toHaveCount(3);
  await expect(changes.nth(2)).toContainText(has("1 Jul 2028−400 sharesfor 9 000 kr"));
  await expect(changes.nth(2)).toContainText("Only if Exit happens");
  const sale = (await written(page)).at(-1)!;
  expect(sale.type).toBe("shareChange");
  expect(sale.fields).toMatchObject({ date: "", offset: 30, shares: -400, price: 9000 });
  // It isn't planned, so the shares owned are as they were.
  await expect(fact(page, "Shares owned")).toHaveText(has("2 000"));

  // An option needs the account that pays, and the day it is used.
  await page.getByRole("button", { name: "Add an option" }).click();
  sheet = page.getByRole("dialog", { name: "New option" });
  await type(sheet, "Shares", "500");
  await type(sheet, "Strike price", "2");
  await expect(sheet.getByRole("button", { name: "Add the option" })).toBeDisabled();
  await sheet.getByLabel("Paid from").selectOption({ label: "Checking" });
  await expect(sheet.getByRole("button", { name: "Add the option" })).toBeDisabled();
  await type(sheet, "Used on", "2030-01-01");
  await sheet.getByRole("button", { name: "Add the option" }).click();
  await expect(list(page, "Options")).toContainText([has("Used on 1 Jan 2030, paid from Checking500 sharesat 2,00 kr")]);
  expect((await written(page)).at(-1)!.fields).toMatchObject({ shares: 500, strike: 2, end: "2030-01-01" });

  // Changing the round saves it again, with the time: only what changed, and savedAt.
  await open(rounds.first());
  await type(page.getByRole("list", { name: "Investment rounds" }), "Investment", "3000000");
  await expect.poll(async () => (await written(page)).at(-1)!.fields["investment"]).toBe(3000000);
  const again = (await written(page)).at(-1)!;
  expect(Object.keys(again.fields).sort()).toEqual(["investment", "savedAt"]);
  expect(again.fields["savedAt"] as number).toBeGreaterThanOrEqual(savedFirst);
  await expect(fact(page, "Shares in total")).toHaveText(has("1 300 000"));
  // Into the Event, it counts as saved then, and no longer values the account.
  await page.getByRole("list", { name: "Investment rounds" }).getByLabel("Event").selectOption({ label: "Exit (1 Jun 2028, unplanned)" });
  await expect.poll(async () => Object.keys((await written(page)).at(-1)!.fields).sort()).toEqual(["date", "event", "offset", "savedAt"]);
  await expect(rounds.first()).toContainText("Only if Exit happens");
  await expect(now(page)).toContainText("No investment round values it yet.");

  // Deleting a share change is undone with one Undo.
  await open(changes.nth(0));
  await changes.nth(0).getByRole("button", { name: "Delete this share change" }).click();
  await expect(changes).toHaveCount(2);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(changes).toHaveCount(3);
});

test("changing a Startup Share account to one that holds money asks first, removes its rounds, share changes and options, and one Undo brings them back", async ({ page }) => {
  await openMade(page, household());
  await openAccount(page, "Shares");
  const holds = page.getByLabel("What it holds");
  await expect(holds).toHaveValue("shares");
  for (const name of ["Investment rounds", "Share changes", "Options"]) await expect(list(page, name)).toHaveCount(1);
  const edits = (await written(page)).length;

  // It asks, and says how many of each go.
  await holds.selectOption({ label: "Money" });
  const asked = page.getByRole("dialog", { name: "Change Shares to one that holds money?" });
  await expect(asked).toContainText("Its 1 investment round, 1 share change and 1 option will be removed");
  // Cancel changes nothing, and the list says what is stored again.
  await asked.getByRole("button", { name: "Cancel" }).click();
  await expect(asked).toBeHidden();
  await expect(holds).toHaveValue("shares");
  await expect(list(page, "Investment rounds")).toHaveCount(1);
  expect((await written(page)).length).toBe(edits);

  // Going on makes it an ordinary account: it has balances and growth, and nothing of the shares.
  await holds.selectOption({ label: "Money" });
  await asked.getByRole("button", { name: "Change and remove them" }).click();
  await expect(asked).toBeHidden();
  await expect(holds).toHaveValue("money");
  await expect(page.getByRole("heading", { level: 2, name: "Balances" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Investment rounds" })).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Shares holds money now, without its 1 investment round, 1 share change and 1 option");
  const made = (await written(page)).slice(edits);
  expect(made.map((edit) => [edit.type, edit.fields])).toEqual([
    ["account", { startup: false, taxRate: null, valuationDiscount: null }],
    ["round", { deleted: true }],
    ["shareChange", { deleted: true }],
    ["option", { deleted: true }],
  ]);

  // One Undo brings all of it back, with its tax rate and discount.
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(holds).toHaveValue("shares");
  for (const name of ["Investment rounds", "Share changes", "Options"]) await expect(list(page, name)).toHaveCount(1);
  await expect(page.getByLabel("Tax rate")).toHaveValue("30");

  // An account without any of them changes without a question, both ways.
  await page.goto("/balances/accounts/new");
  const sheet = page.getByRole("dialog", { name: "New account" });
  await sheet.getByLabel("Name").fill("Empty shares");
  await sheet.getByLabel("What it holds").selectOption({ label: "Startup shares" });
  await sheet.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Empty shares" })).toBeVisible();
  await holds.selectOption({ label: "Money" });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(holds).toHaveValue("money");
  await lastWritten(page, "account", { startup: false, taxRate: null, valuationDiscount: null });
  await holds.selectOption({ label: "Startup shares" });
  await lastWritten(page, "account", { startup: true, taxRate: 0.15, valuationDiscount: 0.5 });
});

test("someone who may only look sees the rounds, share changes and options, and changes none", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  await openMade(anna, household());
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

  await openAccount(bert, "Shares");
  for (const name of ["Investment rounds", "Share changes", "Options"]) {
    await expect(list(bert, name)).toHaveCount(1);
    await list(bert, name).getByRole("button").first().click();
  }
  await expect(bert.getByLabel("Valuation before the round")).toBeDisabled();
  await expect(bert.getByLabel("Total price")).toBeDisabled();
  await expect(bert.getByLabel("Strike price")).toBeDisabled();
  const controls = bert.locator("main").locator("input, select, textarea");
  expect(await controls.count()).toBeGreaterThan(12);
  expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
  for (const name of ["Add a round", "Add a share change", "Add an option", "Delete this round", "Delete this share change", "Delete this option"]) {
    await expect(bert.getByRole("button", { name })).toHaveCount(0);
  }
});
