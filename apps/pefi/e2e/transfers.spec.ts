// The Transfer Templates: pefigo's list for a reference case, and making,
// ending, duplicating and deleting transfers, phone-sized and wide.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { amount, signedAmount } from "../web/src/ui/format.ts";
import { tables } from "../web/test/money-made.ts";
import { openMade } from "./balances.made.ts";
import { lastWritten, places, signIn, sizes, synced, unique, written } from "./helpers.ts";
import { exactly, has, openCase, reference } from "./reference.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

const open = async (page: Page) => {
  await places(page).getByRole("link", { name: "Money" }).click();
  await page.getByRole("navigation", { name: "Money" }).getByRole("link", { name: /^Transfers/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Transfers" })).toBeVisible();
};

/** The rows of the list, in its order, without the members of the groups and without what is left out. */
const rows = (page: Page) => page.locator(".transfer-list > section:not(.transfer-left-out) > ul > li > .transfer-row");
/** What a row that pefigo calls Inactive is marked with: why it moves nothing today. */
const INACTIVE = "(Not started|Ended|Nothing now)";
const row = (page: Page, name: string) => rows(page).filter({ has: page.locator(".transfer-name", { hasText: new RegExp(`^${name}(Active|${INACTIVE}|Disabled)$`) }) });
/** A row's name and state as the list writes them, for pefigo's name and state. */
const named = (r: { name: string; state: string }): RegExp => (r.state === "Inactive" ? new RegExp(`^${r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${INACTIVE}$`) : exactly(`${r.name}${r.state}`));
/** What a row moves today, as it is written. */
const moves = (page: Page, name: string) => row(page, name).locator(".transfer-moves > .amount:first-child");
const month = (page: Page) => page.getByRole("region", { name: "A month" });
const field = (within: Page | Locator, label: string) => within.getByLabel(label, { exact: true });

/** Types into a field and leaves it, which is what saves it. */
async function type(input: Locator, text: string): Promise<void> {
  await input.fill(text);
  await input.blur();
}

/** What pefigo's row moves, as the list writes it: income with a plus, an expense with a minus. */
function moved(recorded: any): string {
  if (recorded.from_account_id === "") return signedAmount(recorded.amount);
  if (recorded.to_account_id === "") return signedAmount(0 - recorded.amount);
  return amount(recorded.amount);
}

/** Adds a transfer with the sheet, which leads to its page. */
async function add(page: Page, name: string, fill: (sheet: Locator) => Promise<void>): Promise<void> {
  await page.getByRole("link", { name: "Add a transfer" }).first().click();
  const sheet = page.getByRole("dialog", { name: "New transfer" });
  await field(sheet, "Name").fill(name);
  await fill(sheet);
  await sheet.getByRole("button", { name: "Add the transfer" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("the list of a reference case has pefigo's rows", async ({ page }) => {
      // 23 rows, 5 of them groups, in every state, and 6 that the Baseline leaves out.
      const c = reference("generated/78");
      const schedule = c.expect["schedule"];
      await openCase(page, c);
      await open(page);

      // Every row in pefigo's order, with its state and what it moves today.
      await expect(rows(page).locator(".transfer-name")).toHaveText(schedule.rows.map(named));
      await expect(rows(page).locator(".transfer-moves > .amount:first-child")).toHaveText(schedule.rows.map((r: any) => exactly(moved(r))));
      for (const [state, mark] of [
        ["Inactive", new RegExp(`^${INACTIVE}$`)],
        ["Disabled", exactly("Disabled")],
      ] as const) {
        await expect(rows(page).locator(".mark", { hasText: mark })).toHaveCount(schedule.rows.filter((r: any) => r.state === state).length);
      }

      // The sums of a month, and pefigo's count: a Bill account by its Bills.
      await expect(month(page).locator(".figure")).toHaveText(exactly(amount(schedule.monthly_income + schedule.monthly_expenses)));
      await expect(month(page).getByRole("definition")).toHaveText([exactly(signedAmount(schedule.monthly_income)), exactly(signedAmount(schedule.monthly_expenses)), "29"]);

      // A group opens to its members, and leads to the Bill account that makes it.
      const group = schedule.rows.find((r: any) => r.name === "Abonnemang");
      await row(page, "Abonnemang").click();
      const parts = page.getByRole("list", { name: "Parts of Abonnemang" });
      await expect(parts.locator(".transfer-name")).toHaveText(group.members.map(named));
      await expect(parts.locator(".transfer-moves > .amount:first-child")).toHaveText(group.members.map((m: any) => exactly(moved(m))));
      await parts.getByRole("link", { name: "Open the Bill account Abonnemang" }).click();
      await expect(page).toHaveURL(/\/money\/bills\/[^/]+$/);
      // Back in the list, it is still open.
      await page.goBack();
      await expect(page.getByRole("list", { name: "Parts of Abonnemang" })).toBeVisible();
      await row(page, "Abonnemang").click();
      await expect(page.getByRole("list", { name: "Parts of Abonnemang" })).toBeHidden();

      // What the Baseline leaves out, with why.
      const out = page.getByRole("region", { name: "Left out of the Baseline" });
      await expect(out.locator(".transfer-name")).toHaveText(schedule.left_out.map((t: any) => t.name));
      await expect(out.locator(".mark")).toHaveText(schedule.left_out.map((t: any) => (t.reason === "event" ? "Only if Nytt jobb happens" : "Uses an account of an Event that isn’t planned")));

      // A stored one leads to its own page, which says what it moves today.
      await row(page, "Gåva 6").click();
      await expect(page.getByRole("heading", { level: 1, name: "Gåva 6" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Today" })).toContainText(has(amount(21597)));
      await expect(page.getByRole("region", { name: "Today" })).toContainText("Active");
    });

    test("an income, an expense and a transfer between accounts are made, ended, duplicated, deleted and brought back", async ({ page }) => {
      await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
      await openMade(page);
      await open(page);
      await expect(page.getByText("There are no transfers yet.")).toBeVisible();

      // An income with an uncertain amount. It needs a name.
      await page.getByRole("link", { name: "Add a transfer" }).first().click();
      const sheet = page.getByRole("dialog", { name: "New transfer" });
      await expect(sheet.getByRole("button", { name: "Add the transfer" })).toBeDisabled();
      // Every month on today's day, from today on, and enabled, as a new Salary is.
      await expect(field(sheet, "Happens")).toHaveValue("monthly");
      await expect(sheet.getByLabel("Happens: day")).toHaveValue("15");
      await expect(field(sheet, "Start")).toHaveValue("2026-06-15");
      await expect(field(sheet, "Enabled")).toBeChecked();
      await field(sheet, "Name").fill("Pay");
      await field(sheet, "To").selectOption({ label: "Checking" });
      // The other side can't be the same account.
      await expect(field(sheet, "From").getByRole("option", { name: "Checking" })).toHaveCount(0);
      await type(field(sheet, "Amount"), "normal(31 000; 500)");
      await sheet.getByRole("button", { name: "Add the transfer" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Pay" })).toBeVisible();
      const made = (await written(page)).at(-1)!;
      expect(made.type).toBe("transfer");
      expect(made.fields).toMatchObject({ name: "Pay", from: null, amountType: "fixed", amount: "normal(31000,500)", percent: 0, priority: 0, recurrence: "*-*-15", onceOffset: null, start: "2026-06-15", startOffset: null, disabled: false, event: null });
      // Made here, it has no place among those pefigo stored in one moment.
      expect("order" in made.fields).toBe(false);
      const today = page.getByRole("region", { name: "Today" });
      await expect(today).toContainText(has("31 000 kr"));
      await expect(today).toContainText("Active");
      await expect(today).toContainText(/Brings .* into Checking, every month on the 15th\./);

      // An expense on another day of the month.
      await page.getByRole("link", { name: "Back", exact: true }).click();
      await add(page, "Rent", async (sheet) => {
        await field(sheet, "From").selectOption({ label: "Checking" });
        await type(field(sheet, "Amount"), "9 000");
        await sheet.getByLabel("Happens: day").selectOption("27");
      });
      expect((await written(page)).at(-1)!.fields).toMatchObject({ name: "Rent", to: null, amount: "9000", recurrence: "*-*-27", disabled: false });
      await expect(today).toContainText(/Takes .* out of Checking, every month on the 27th\./);

      // A share of an account, moved to another. One can be made that does nothing until it is turned on.
      await page.getByRole("link", { name: "Back", exact: true }).click();
      await add(page, "Saving", async (sheet) => {
        await field(sheet, "From").selectOption({ label: "Checking" });
        await field(sheet, "To").selectOption({ label: "Savings" });
        await field(sheet, "Amount is").selectOption("percent");
        await type(field(sheet, "Percentage"), "10");
        await field(sheet, "Enabled").uncheck();
      });
      expect((await written(page)).at(-1)!.fields).toMatchObject({ name: "Saving", amountType: "percent", percent: 0.1, disabled: true });
      await expect(today).toContainText("Disabled");
      await expect(today).toContainText(/Moves 10\s% of what Checking holds from Checking to Savings, every month on the 15th\./);
      await field(page, "Enabled").check();
      await lastWritten(page, "transfer", { disabled: false });
      await expect(today).toContainText("Active");
      await type(field(page, "Priority"), "2");
      await lastWritten(page, "transfer", { priority: 2 });

      // pefigo's checks: what can't be saved stays as typed, with the reason next to it, and nothing is written.
      const edits = (await written(page)).length;
      await type(field(page, "Name"), "");
      await expect(page.getByRole("alert").filter({ hasText: "This can’t be empty." })).toBeVisible();
      await field(page, "Happens").selectOption("typed");
      await type(page.getByLabel("Happens: pattern"), "the 25th");
      await expect(page.getByRole("alert").filter({ hasText: /pattern/ })).toBeVisible();
      expect((await written(page)).length).toBe(edits);
      await type(field(page, "Name"), "Saving");
      await type(page.getByLabel("Happens: pattern"), "*-*-15");

      // The list has the three, each under its recurrence, and the month's sums.
      await page.getByRole("link", { name: "Back", exact: true }).click();
      await expect(rows(page).locator(".transfer-name")).toHaveText(["PayActive", "SavingActive", "RentActive"]);
      await expect(page.getByRole("region", { name: "Every month on the 15th" }).getByRole("link")).toHaveCount(2);
      await expect(moves(page, "Pay")).toHaveText(exactly("+31 000 kr"));
      await expect(moves(page, "Rent")).toHaveText(exactly("−9 000 kr"));
      await expect(row(page, "Saving")).toContainText(has("10 %"));
      await expect(row(page, "Saving")).toContainText("Priority 2");
      await expect(row(page, "Saving")).toContainText("Checking → Savings");
      await expect(month(page).getByRole("definition")).toHaveText([exactly("+31 000 kr"), exactly("−9 000 kr"), "3"]);

      // An End: the first day the rent no longer applies.
      await row(page, "Rent").click();
      const ends = page.getByRole("list", { name: "Ends" }).getByRole("listitem");
      await expect(page.getByText("No End: it goes on.")).toBeVisible();
      await page.getByRole("button", { name: "Add an End" }).click();
      const end = page.getByRole("dialog", { name: "New End" });
      await expect(end.getByRole("button", { name: "Add the End" })).toBeDisabled();
      await field(end, "End Date").fill("2027-06-01");
      await end.getByRole("button", { name: "Add the End" }).click();
      await expect(ends).toHaveCount(1);
      await expect(ends).toContainText(has("Ends 1 Jun 2027"));
      await expect(ends).toContainText("Ends it");
      const ended = (await written(page)).at(-1)!;
      expect(ended.type).toBe("transferEnd");
      expect(ended.fields).toMatchObject({ date: "2027-06-01", offset: null, event: null });
      await expect(today).toContainText(has("Until 1 Jun 2027."));

      // A copy has its fields and its End, and nothing of pefigo's order.
      const original = page.url();
      const before = (await written(page)).length;
      await page.getByRole("button", { name: "Duplicate" }).click();
      await expect(page.locator(".toast")).toContainText("This is the copy of Rent");
      await expect(page).not.toHaveURL(original);
      await expect(page.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
      await expect(ends).toHaveCount(1);
      await expect(ends).toContainText(has("Ends 1 Jun 2027"));
      const copied = (await written(page)).slice(before);
      expect(copied.map((edit) => edit.type)).toEqual(["transfer", "transferEnd"]);
      expect(copied[0]!.fields).toMatchObject({ name: "Rent", to: null, amount: "9000", recurrence: "*-*-27", start: "2026-06-15", disabled: false });
      expect("order" in copied[0]!.fields).toBe(false);
      expect(copied[1]!.fields).toMatchObject({ date: "2027-06-01", offset: null, event: null });

      // The two are alike, so the list has them as one row, as pefigo does.
      await page.goto("/money/transfers");
      await expect(rows(page).locator(".transfer-name")).toHaveText(["PayActive", "SavingActive", "RentActive"]);
      await expect(moves(page, "Rent")).toHaveText(exactly("−18 000 kr"));
      await expect(row(page, "Rent")).toContainText("2 parts");
      // pefigo counts such a row once.
      await expect(month(page).getByRole("definition")).toHaveText([exactly("+31 000 kr"), exactly("−18 000 kr"), "3"]);
      await row(page, "Rent").click();
      const parts = page.getByRole("list", { name: "Parts of Rent" }).getByRole("link");
      await expect(parts).toHaveCount(2);

      // Deleting one takes its End along, and Undo brings both back.
      await parts.first().click();
      await expect(page.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
      await page.getByRole("button", { name: "Delete the transfer" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Transfers" })).toBeVisible();
      await expect(moves(page, "Rent")).toHaveText(exactly("−9 000 kr"));
      await expect(row(page, "Rent")).not.toContainText("2 parts");
      await expect(page.locator(".toast")).toContainText("Rent");
      await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
      await expect(moves(page, "Rent")).toHaveText(exactly("−18 000 kr"));
      // Deleting led back to the list as it was left: the row is still open, after loading again too.
      await page.reload();
      await expect(row(page, "Rent")).toContainText("2 parts");
      for (const index of [0, 1]) {
        await page.getByRole("list", { name: "Parts of Rent" }).getByRole("link").nth(index).click();
        await expect(ends).toHaveCount(1);
        await page.goBack();
      }
    });
  });
}

test("a transfer in an Event happens on days after it, and an End can be in another Event", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await openMade(page, tables());
  // The ids of the two Events and of the account, which the form's choices have.
  await page.goto("/money/transfers/new");
  const sheet = page.getByRole("dialog", { name: "New transfer" });
  const chosen = async (label: string, name: RegExp) => (await field(sheet, label).locator("option").filter({ hasText: name }).first().getAttribute("value"))!;
  const [move, yearOff, checking] = [await chosen("Event", /^Move/), await chosen("Event", /^A year off/), await chosen("From", /^Checking/)];
  expect([move, yearOff, checking].every((id) => id.length > 8)).toBe(true);

  // The address says where a new one starts: in the Event, from the account.
  await page.goto(`/money/transfers/new?event=${move}&from=${checking}`);
  await expect(field(sheet, "Event")).toHaveValue(move);
  await expect(field(sheet, "From")).toHaveValue(checking);
  await expect(field(sheet, "Start")).toHaveValue("+0");
  await field(sheet, "Name").fill("Movers");
  await type(field(sheet, "Amount"), "12 000");
  // Once, on a day counted from the Event's.
  await field(sheet, "Happens").selectOption("once");
  await expect(field(sheet, "Start")).toBeHidden();
  await type(field(sheet, "When"), "+3");
  await sheet.getByRole("button", { name: "Add the transfer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Movers" })).toBeVisible();
  // In an Event too, a new one is enabled.
  expect((await written(page)).at(-1)!.fields).toMatchObject({ name: "Movers", from: checking, event: move, recurrence: "", onceOffset: 3, start: "", startOffset: 3, amount: "12000", disabled: false });
  await expect(page.getByRole("region", { name: "Today" })).toContainText(/once, on 4\sMarch\s2027\./);

  // The rent ends with the move, though it isn't in that Event: an End in an Event.
  await page.goto("/money/transfers");
  await row(page, "Rent").click();
  const ends = page.getByRole("list", { name: "Ends" }).getByRole("listitem");
  await expect(ends).toHaveCount(1);
  await expect(ends).toContainText("In Move");
  await expect(ends).toContainText(has("Ends 1 Mar 2027"));
  // One more, in an Event that isn't planned: it waits for the Event, and the other one goes on ending it.
  await page.getByRole("button", { name: "Add an End" }).click();
  const end = page.getByRole("dialog", { name: "New End" });
  await field(end, "Event").selectOption(yearOff);
  await end.getByRole("button", { name: "Add the End" }).click();
  await expect(ends).toHaveCount(2);
  await expect(ends.nth(0)).toContainText("Ends it");
  await expect(ends.nth(1)).toContainText("Only if A year off happens");
  expect((await written(page)).at(-1)!).toMatchObject({ type: "transferEnd", fields: { date: "", offset: 0, event: yearOff } });
});

test("someone who may only look sees every transfer and changes none", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  await openMade(anna, tables());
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

  // Without a clock that stands still, so only what holds on any day: the pay has no end.
  await open(bert);
  await expect(moves(bert, "Pay")).toHaveText(exactly("+31 000 kr"));
  await expect(bert.getByRole("link", { name: "Add a transfer" })).toBeHidden();
  // The sheet's address opens nothing.
  await bert.goto("/money/transfers/new");
  await expect(bert.getByRole("heading", { level: 1, name: "Transfers" })).toBeVisible();
  await expect(bert.getByRole("dialog")).toBeHidden();

  // Its page has everything to read, and nothing to change.
  await row(bert, "Rent").click();
  await expect(bert.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
  await expect(field(bert, "Name")).toHaveValue("Rent");
  const controls = bert.locator("main").locator("input, select, textarea");
  expect(await controls.count()).toBeGreaterThan(8);
  expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
  for (const name of ["Duplicate", "Delete the transfer", "Add an End", "Delete this End"]) await expect(bert.getByRole("button", { name })).toBeHidden();
  const ends = bert.getByRole("list", { name: "Ends" }).getByRole("listitem");
  await expect(ends).toHaveCount(1);
  await ends.getByRole("button").first().click();
  await expect(field(ends, "End Date")).toBeDisabled();

  // The rest of Money is there to read too.
  await bert.goto("/money/budget");
  await expect(bert.getByRole("region", { name: "Monthly budget" })).toBeVisible();
  await expect(bert.getByRole("region", { name: "Housing" })).toContainText("Power");
  await bert.goto("/money/cashflows");
  await expect(bert.getByRole("region", { name: "Every flow" })).toContainText("to Expenses");
  await bert.goto("/money/payday");
  await expect(bert.getByRole("heading", { level: 1, name: "Payday" })).toBeVisible();
});
