import { expect, test, type Page } from "@playwright/test";
import { amount } from "../web/src/ui/format.ts";
import { household, row } from "../web/test/made.ts";
import { importMade } from "./balances.made.ts";
import { group, moment, openEvent } from "./future.made.ts";
import { lastWritten, places, signIn, sizes, synced, unique, written } from "./helpers.ts";
import { has, importCase, reference } from "./reference.ts";

// Five Events, three planned and two not, that hold accounts, a growth model, a transfer, Ends, Salary Amounts, Bills
// with amounts and an End, an investment round and a share change. Its Default Currency is GBP.
const CASE = "generated/73";

const entries = (page: Page, title: string) => group(page, title).getByRole("listitem");
const worth = (page: Page) => page.getByRole("region", { name: "Net worth" });
const planned = (page: Page) => page.getByRole("switch", { name: /^Planned/ });
const toast = (page: Page) => page.getByRole("status").filter({ hasText: /is |are / });

async function setDate(page: Page, date: string): Promise<void> {
  await page.getByLabel("Date", { exact: true }).fill(date);
  await page.getByLabel("Date", { exact: true }).blur();
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("an Event's page lists what is in it by kind, on the days that follow from its date, and moving it moves them", async ({ page }) => {
      const c = reference(CASE);
      await importCase(page, c);
      await places(page).getByRole("link", { name: "Future" }).click();
      await moment(page, "Nytt jobb").click();
      await expect(page.getByRole("heading", { level: 1, name: "Nytt jobb" })).toBeVisible();
      const when = page.getByRole("region", { name: "When" });
      await expect(when.getByRole("heading")).toHaveText("Planned");
      await expect(when).toContainText(has("14 February 2028"));

      // 367 days before 14 February 2028, and so on: each is the Event's date and its days.
      await expect(entries(page, "Transfers")).toHaveCount(1);
      await expect(entries(page, "Transfers")).toContainText([has("Fickpengar 5Transfer Template, Every dayFrom 12 Feb 2027 (−367 days)")]);
      await expect(entries(page, "Salaries")).toContainText([has("Lön ASalary Amount, of one in the BaselineFrom 5 Feb 2027 (−374 days)"), has("Lön BSalary Amount, of one in the BaselineFrom 29 Dec 2028 (+319 days)")]);
      // A part of a Bill that is in another Event is shown as what it is.
      await expect(entries(page, "Bills")).toContainText([has("MobilBill Amount, of one in BarnFrom 11 Nov 2025 (−825 days)")]);
      await expect(page.getByRole("region", { name: "What it adds" }).getByRole("region")).toHaveCount(3);

      // Moving the Event is one change, of its date.
      const before = (await written(page)).length;
      await expect(page.getByText("Moving it moves every date in it: 4 dates of 4 entries.")).toBeVisible();
      await setDate(page, "2028-03-15");
      await expect(toast(page)).toContainText("Nytt jobb is 30 days later, with 4 dates of 4 entries");
      await lastWritten(page, "event", { date: "2028-03-15" });
      expect((await written(page)).length).toBe(before + 1);
      await expect(when).toContainText(has("15 March 2028"));
      await expect(entries(page, "Transfers")).toContainText([has("From 14 Mar 2027 (−367 days)")]);
      await expect(entries(page, "Salaries")).toContainText([has("From 7 Mar 2027 (−374 days)"), has("From 28 Jan 2029 (+319 days)")]);
      await expect(entries(page, "Bills")).toContainText([has("From 11 Dec 2025 (−825 days)")]);
      // And one Undo moves all of it back.
      await page.getByRole("button", { name: "Undo" }).click();
      await lastWritten(page, "event", { date: "2028-02-14" });
      await expect(entries(page, "Transfers")).toContainText([has("From 12 Feb 2027 (−367 days)")]);

      // Each entry leads to the page it is edited on.
      const transfers = (c.export.tables["transfer_template"] ?? []) as { id: string; name: string }[];
      const old = transfers.find((t) => t.name === "Fickpengar 5")!.id;
      await expect(entries(page, "Transfers").getByRole("link")).toHaveAttribute("href", new RegExp(`^/money/transfers/.*-${old}$`));
      await expect(entries(page, "Bills").getByRole("link")).toHaveAttribute("href", /^\/money\/bills\/item\//);
      await expect(entries(page, "Salaries").getByRole("link").first()).toHaveAttribute("href", /^\/money\/salaries\//);
    });

    test("an entry is taken out of its Event, to the Baseline or to another Event, and Undo puts it back", async ({ page }) => {
      await importCase(page, reference(CASE));
      await openEvent(page, "Nytt jobb");
      await page.getByRole("button", { name: "Move Fickpengar 5 out of Nytt jobb" }).click();
      const sheet = page.getByRole("dialog", { name: "Move Fickpengar 5" });
      await expect(sheet.getByRole("list", { name: "Move to" }).getByRole("button")).toContainText(["The Baseline", has("Flytt (28 Oct 2025)"), has("Exit (17 Apr 2026)"), has("Barn (30 Nov 2026, unplanned)"), has("Bilköp (13 Dec 2027, unplanned)")]);
      await sheet.getByRole("button", { name: /^The Baseline/ }).click();
      await expect(toast(page)).toContainText("Fickpengar 5 is now in the Baseline");
      // It keeps the day it started on, as a date.
      await lastWritten(page, "transfer", { event: null, start: "2027-02-12", startOffset: null });
      await expect(group(page, "Transfers")).toBeHidden();
      await expect(page.getByText("Moving it moves every date in it: 3 dates of 3 entries.")).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(entries(page, "Transfers")).toContainText([has("From 12 Feb 2027 (−367 days)")]);

      // To another Event: the same day, counted from that Event's date.
      await page.getByRole("button", { name: "Move Fickpengar 5 out of Nytt jobb" }).click();
      await sheet.getByRole("button", { name: /^Exit/ }).click();
      await expect(toast(page)).toContainText("Fickpengar 5 is now in Exit");
      await expect(group(page, "Transfers")).toBeHidden();
      await openEvent(page, "Exit");
      await expect(entries(page, "Transfers")).toContainText([has("Ends on 6 Oct 2025 (−193 days)"), has("Fickpengar 5Transfer Template, Every dayFrom 12 Feb 2027 (+301 days)")]);
      // An End leaves its Event on the page of what it ends, as in pefigo.
      await expect(entries(page, "Transfers").first().getByRole("button")).toHaveCount(0);
      await expect(entries(page, "Transfers").last().getByRole("button", { name: "Move Fickpengar 5 out of Exit" })).toBeVisible();
    });

    test("an Event is deleted with what is in it or without, and one Undo brings back either", async ({ page }) => {
      const c = reference(CASE);
      await importCase(page, c);
      await openEvent(page, "Flytt");
      await expect(page.getByRole("region", { name: "What it adds" }).getByRole("listitem")).toHaveCount(4);

      // With what is in it.
      await page.getByRole("button", { name: "Delete the Event" }).click();
      const sheet = page.getByRole("dialog", { name: "Delete Flytt" });
      await expect(sheet).toContainText("It has 4 entries. Either way can be undone.");
      await sheet.getByRole("button", { name: /^Delete what is in it too/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Future" })).toBeVisible();
      await expect(toast(page)).toContainText(/^Flytt is deleted, with 1 account, /);
      await expect(moment(page, "Flytt")).toBeHidden();
      await page.getByRole("button", { name: "Undo" }).click();
      await moment(page, "Flytt").click();
      await expect(page.getByRole("region", { name: "What it adds" }).getByRole("listitem")).toHaveCount(4);
      await expect(entries(page, "Bills")).toContainText([/^GymBill/, /^HemförsäkringBill/, has("GymBill endEnds on 12 Dec 2027 (+775 days)")]);

      // Keeping what is in it: it joins the Baseline on the same days.
      await page.getByRole("button", { name: "Delete the Event" }).click();
      await sheet.getByRole("button", { name: /^Keep what is in it/ }).click();
      await expect(toast(page)).toContainText("Flytt is deleted. Its 4 entries are in the Baseline now");
      await expect(moment(page, "Flytt")).toBeHidden();
      const kept = await written(page);
      expect(kept.filter((w) => w.type === "billEnd").at(-1)!.fields).toEqual({ event: null, date: "2027-12-12", offset: null });
      await page.getByRole("button", { name: "Undo" }).click();
      await moment(page, "Flytt").click();
      await expect(entries(page, "Bills")).toContainText([/^GymBill/, /^HemförsäkringBill/, has("GymBill endEnds on 12 Dec 2027 (+775 days)")]);

      // Kept for good: its account is still there, and deleted with its Event, the account of another is gone.
      await page.getByRole("button", { name: "Delete the Event" }).click();
      await sheet.getByRole("button", { name: /^Keep what is in it/ }).click();
      await expect(moment(page, "Flytt")).toBeHidden();
      await moment(page, "Exit").click();
      await page.getByRole("button", { name: "Delete the Event" }).click();
      await page.getByRole("dialog", { name: "Delete Exit" }).getByRole("button", { name: /^Delete what is in it too/ }).click();
      await expect(moment(page, "Exit")).toBeHidden();
      await page.goto("/balances/accounts");
      await expect(page.getByRole("link", { name: /^Resor/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /^CSN/ })).toBeHidden();
      const csn = c.expect.accounts.find((a: { name: string }) => a.name === "CSN")!.current_balance!;
      await expect(worth(page)).toContainText(has(amount(c.expect.net_worth.total - csn, "GBP")));
    });
  });
}

/** The made-up household with its Event not planned: a loan of 2 000 000 and a deposit that only happen with it. */
const unplanned = () => ({ ...household(), event: [row.event("event-apartment", 21244, { name: "Apartment", planned: false })], special_date: [row.specialDate("day-soon-00001", "2027-03-01", { name: "Soon" })] });

test("an unplanned Event is planned, and what it adds joins the schedule", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-06-01T12:00:00") });
  await importMade(page, unplanned());
  // pefigo lists the transfer of an Event that isn't planned as left out.
  const leftOut = page.getByRole("region", { name: "Left out of the Baseline" });
  await page.goto("/money/transfers");
  await expect(leftOut).toContainText("Deposit");
  await expect(leftOut).toContainText("Only if Apartment happens");

  await openEvent(page, "Apartment");
  const when = page.getByRole("region", { name: "When" });
  await expect(when.getByRole("heading")).toHaveText("Unplanned");
  await expect(when).toContainText("Left out of the Baseline");
  // It leads to the forecast with it.
  await expect(when.getByRole("link", { name: /^See the forecast with it/ })).toHaveAttribute("href", /^\/future\/forecast\?with=.*-event-apartment$/);
  await expect(planned(page)).not.toBeChecked();
  await planned(page).check();
  await lastWritten(page, "event", { unplanned: false });
  await expect(when.getByRole("heading")).toHaveText("Planned");
  await expect(when).toContainText("In the Baseline");
  await expect(when.getByRole("link", { name: /^See the forecast with it/ })).toBeHidden();
  await page.goto("/future");
  await expect(moment(page, "Apartment")).toContainText("Planned");
  await page.goto("/money/transfers");
  await expect(page.getByText("Deposit").first()).toBeVisible();
  await expect(leftOut).toBeHidden();
});

test("the Net Worth counts the account of an Event whether it is planned or not, as pefigo's", async ({ page }) => {
  const c = reference(CASE);
  await importCase(page, c);
  await page.goto("/balances/accounts");
  await expect(worth(page)).toContainText(has(amount(c.expect.net_worth.total, "GBP")));
  await openEvent(page, "Exit");
  await planned(page).uncheck();
  await lastWritten(page, "event", { unplanned: true });
  await expect(page.getByRole("region", { name: "When" }).getByRole("heading")).toHaveText("Unplanned");
  await page.goto("/balances/accounts");
  await expect(page.getByRole("link", { name: /^CSN/ })).toBeVisible();
  await expect(worth(page)).toContainText(has(amount(c.expect.net_worth.total, "GBP")));
  // The reference case's own unplanned Event leads to the forecast with it.
  await openEvent(page, "Barn");
  const old = c.expect.baseline.left_out_events.find((e: { name: string }) => e.name === "Barn")!.id;
  await expect(page.getByRole("link", { name: /^See the forecast with it/ })).toHaveAttribute("href", new RegExp(`^/future/forecast\\?with=.*-${old}$`));
  await expect(entries(page, "Startup shares")).toContainText([has("Aktier i ProvbolagetShare change, of one in the BaselineOn 9 Dec 2031 (+1835 days)")]);
});

test("an unplanned Event shows what it would do to the Net Worth at the end of the Overview's forecast", async ({ page }) => {
  test.setTimeout(120_000);
  // A loan of 2 000 000 in an Event that isn't planned, and a forecast to the Special Date of 1 March 2027, whose last day with a point is 1 January.
  await page.clock.install({ time: new Date("2026-06-01T12:00:00") });
  await importMade(page, unplanned());
  await openEvent(page, "Apartment");
  const when = page.getByRole("region", { name: "When" });
  const figures = when.getByRole("definition");
  await expect(figures).toHaveCount(3, { timeout: 90_000 });
  await expect(when.getByRole("term")).toHaveText([has("Net Worth on 1 Jan 2027 with it"), "Without it", "The difference"]);
  const read = async (i: number) => Number((await figures.nth(i).innerText()).replace(/[^0-9−+-]/g, "").replace("−", "-"));
  const [withIt, without, more] = [await read(0), await read(1), await read(2)];
  expect(Math.abs(withIt - without - more)).toBeLessThanOrEqual(1);
  // The loan is the difference, but for what the futures drawn differ by.
  expect(Math.abs(more + 2_000_000)).toBeLessThan(20_000);
  expect(without).toBeGreaterThan(100_000);
  // Planned, there is nothing to compare.
  await planned(page).check();
  await expect(figures).toHaveCount(0);
});

test("an Event is made, checked as pefigo checks it, and filled from its page", async ({ page }) => {
  await importMade(page, household());
  await places(page).getByRole("link", { name: "Future" }).click();
  await page.getByRole("link", { name: "Add an Event" }).first().click();
  const sheet = page.getByRole("dialog", { name: "New Event" });
  const add = sheet.getByRole("button", { name: "Add the Event" });
  // It needs a name and a date.
  await expect(add).toBeDisabled();
  await sheet.getByLabel("Name").fill("Sabbatical");
  await expect(add).toBeDisabled();
  await sheet.getByLabel("Date", { exact: true }).fill("2031-09-01");
  await expect(sheet.getByRole("switch", { name: /^Planned/ })).toBeChecked();
  await add.click();
  await expect(page.getByRole("heading", { level: 1, name: "Sabbatical" })).toBeVisible();
  const made = (await written(page)).at(-1)!;
  expect(made.type).toBe("event");
  expect(made.fields).toMatchObject({ name: "Sabbatical", date: "2031-09-01", unplanned: false });
  await expect(page.getByText("It adds nothing yet.")).toBeVisible();

  // What isn't an Event isn't saved, and the reason stands next to the field.
  const edits = (await written(page)).length;
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByLabel("Name", { exact: true }).blur();
  await expect(page.getByText("This can’t be empty.")).toBeVisible();
  await setDate(page, "1970-01-01");
  await expect(page.getByText("An Event needs a date.")).toBeVisible();
  expect((await written(page)).length).toBe(edits);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Sabbatical" })).toBeVisible();

  // A new account from the Event's page is in the Event.
  const fresh = page.getByRole("region", { name: "What it adds" });
  await expect(fresh.getByRole("link", { name: "Transfer", exact: true })).toHaveAttribute("href", /^\/money\/transfers\/new\?event=/);
  await expect(fresh.getByRole("link", { name: "Salary", exact: true })).toHaveAttribute("href", /^\/money\/salaries\/new\?event=/);
  await expect(fresh.getByRole("link", { name: "Bill", exact: true })).toHaveAttribute("href", /^\/money\/bills\/item\/new\?event=/);
  await fresh.getByRole("link", { name: "Account", exact: true }).click();
  const account = page.getByRole("dialog", { name: "New account" });
  await account.getByLabel("Name").fill("Travel fund");
  await expect(account.getByLabel("Event")).toHaveValue(/.+/);
  await expect(account.getByLabel("Event").locator("option:checked")).toHaveText(has("Sabbatical (1 Sep 2031)"));
  await account.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Travel fund" })).toBeVisible();
  const event = (await written(page)).filter((w) => w.type === "account").at(-1)!.fields["event"];
  expect(typeof event).toBe("string");
  await openEvent(page, "Sabbatical");
  await expect(entries(page, "Accounts")).toContainText([/^Travel fundAccount/]);

  // Empty again, it is deleted without a question, and Undo brings it back.
  await page.getByRole("button", { name: "Move Travel fund out of Sabbatical" }).click();
  await page.getByRole("dialog", { name: "Move Travel fund" }).getByRole("button", { name: /^The Baseline/ }).click();
  await expect(page.getByText("It adds nothing yet.")).toBeVisible();
  await page.getByRole("button", { name: "Delete the Event" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Future" })).toBeVisible();
  await expect(toast(page)).toContainText("Sabbatical is deleted");
  await expect(moment(page, "Sabbatical")).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(moment(page, "Sabbatical")).toBeVisible();
});

test("someone who may only look sees an Event and what is in it, and changes nothing", async ({ browser }) => {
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

  await places(bert).getByRole("link", { name: "Future" }).click();
  await expect(moment(bert, "Event event-apartment")).toContainText("Planned");
  await expect(bert.getByRole("link", { name: "Add an Event" })).toHaveCount(0);
  await moment(bert, "Event event-apartment").click();
  await expect(bert.getByRole("heading", { level: 1, name: "Event event-apartment" })).toBeVisible();
  await expect(entries(bert, "Accounts")).toContainText([/^MortgageAccount/]);
  await expect(entries(bert, "Transfers")).toContainText([has("DepositTransfer Template, OnceOn 21 Mar 2028 (+20 days)")]);
  const controls = bert.locator("main").locator("input, select, textarea");
  expect(await controls.count()).toBeGreaterThanOrEqual(3);
  expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
  await expect(bert.getByRole("button", { name: /^Move / })).toHaveCount(0);
  await expect(bert.getByRole("button", { name: "Delete the Event" })).toHaveCount(0);
  await expect(bert.getByText("New in this Event")).toHaveCount(0);

  // What Anna moves, Bert sees move.
  await anna.goto("/future");
  await moment(anna, "Event event-apartment").click();
  await setDate(anna, "2028-04-01");
  await expect(entries(bert, "Transfers")).toContainText([has("On 21 Apr 2028 (+20 days)")]);
});
