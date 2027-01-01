// The field kit, on its own screen (/more/fields), where each kind of field is
// bound to something stored: what typing into it stores, what a wrong value
// does, and deleting with undo.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { lastWritten, signIn, startEmpty, synced, unique, written } from "./helpers.ts";

/** Skatteverket's list of kommuner, with made-up ones. */
async function kommuner(page: Page): Promise<void> {
  const rows = [
    ["NORDVIK", "NORDVIKS"],
    ["NORDVIK", "SJÖBY"],
    ["ÄLVBY", "ÄLVBY"],
  ].map(([kommun, forsamling]) => ({ år: "2026", kommun, församling: forsamling, "summa, inkl. kyrkoavgift": "33.10", "summa, exkl. kyrkoavgift": "32.05" }));
  await page.route("https://skatteverket.entryscape.net/**", (route) =>
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results: rows, resultCount: rows.length }) }),
  );
}

/** The last day of 2026, at noon, so that what is next and what applies today is known. */
const NOW = new Date(2026, 11, 31, 12);

/** Opens the kit in a new economy and makes its samples. A test can have the clock to itself, to see what happens after a while. */
async function samples(page: Page, clock?: "own"): Promise<void> {
  await (clock ? page.clock.install({ time: NOW }) : page.clock.setFixedTime(NOW));
  await kommuner(page);
  await startEmpty(page);
  await page.goto("/more/fields");
  await page.getByRole("button", { name: "Make samples" }).click();
  await expect(group(page, "A transfer")).toBeVisible();
}

const group = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true });
const field = (within: Locator, label: string): Locator => within.getByLabel(label, { exact: true });

/** Types into a field and leaves it, which is what saves it. */
async function type(input: Locator, text: string): Promise<void> {
  await input.fill(text);
  await input.blur();
}

/** What a field shows, with plain spaces for the ones that numbers are grouped by. */
const shown = (input: Locator) => expect.poll(async () => (await input.inputValue()).replace(/\s/g, " "));

function kit(): void {
  test("each kind of field stores what is typed into it, and only that", async ({ page }) => {
    await samples(page);
    const transfer = group(page, "A transfer");

    // An amount is a number the Swedish way, or a sum, of which the result is kept.
    const amount = field(transfer, "Amount");
    await shown(amount).toBe("2 500");
    await type(amount, "500+23*1,23");
    await lastWritten(page, "transfer", { amount: "528.29" });
    await shown(amount).toBe("528,29");
    await amount.fill("1 234 567,5");
    await amount.press("Enter");
    await lastWritten(page, "transfer", { amount: "1234567.5" });

    // An uncertain one is typed, or made with the helper, and said in words.
    await type(amount, "normal(2 500; 300)");
    await lastWritten(page, "transfer", { amount: "normal(2500,300)" });
    await expect(transfer.getByText(/^Usually around 2\s500\skr: two times out of three between 2\s200\skr and 2\s800\skr\.$/)).toBeVisible();
    await transfer.getByRole("button", { name: "Amount: exact, about or between" }).click();
    const sure = transfer.getByRole("group", { name: "Amount: how sure" });
    await expect(sure.getByRole("button", { name: "About" })).toHaveAttribute("aria-pressed", "true");
    await shown(sure.getByLabel("Usually")).toBe("2 500");
    await sure.getByRole("button", { name: "Between" }).click();
    await sure.getByLabel("Lowest").fill("2 000");
    await sure.getByLabel("Highest").fill("3 000,50");
    await sure.getByRole("button", { name: "Use this" }).click();
    await lastWritten(page, "transfer", { amount: "uniform(2000,3000.5)" });
    await expect(sure).toBeHidden();
    await shown(amount).toBe("uniform(2 000; 3 000,5)");
    await expect(transfer.getByText(/^Anywhere between 2\s000\skr and 3\s001\skr, each as likely as the other\.$/)).toBeVisible();

    // A percentage is typed as percent and stored as a fraction.
    await field(transfer, "Amount is").selectOption("percent");
    await lastWritten(page, "transfer", { amountType: "percent" });
    await type(field(transfer, "Percentage"), "12,5");
    await lastWritten(page, "transfer", { percent: 0.125 });

    // A whole number, and references to an account and a category, or to none.
    await type(field(transfer, "Priority"), "3");
    await lastWritten(page, "transfer", { priority: 3 });
    await expect(field(transfer, "From").locator("optgroup")).toHaveAttribute("label", "Sample type");
    await field(transfer, "From").selectOption({ label: "External (income)" });
    await lastWritten(page, "transfer", { from: null });
    await field(transfer, "Category").selectOption({ label: "None" });
    await lastWritten(page, "transfer", { category: null });

    // The date pattern: how often, on which day, or typed, with the dates it gives.
    const happens = field(transfer, "Happens");
    await expect(happens).toHaveValue("monthly");
    await expect(transfer.getByText("Next: 25 Jan 2027, 25 Feb 2027, 25 Mar 2027.")).toBeVisible();
    await happens.selectOption("everyN");
    await lastWritten(page, "transfer", { recurrence: "*-*/3-25" });
    await expect(transfer.getByText("In March, June, September and December. Next: 25 Mar 2027, 25 Jun 2027, 25 Sep 2027.")).toBeVisible();
    await transfer.getByLabel("Happens: how many months").selectOption("6");
    await lastWritten(page, "transfer", { recurrence: "*-*/6-25" });
    await transfer.getByLabel("Happens: day").selectOption("31");
    await lastWritten(page, "transfer", { recurrence: "*-*/6-31" });
    await expect(transfer.getByText("Months without a 31st are skipped. Choose the last day to have every month.")).toBeVisible();
    // The last day of the month is chosen in words, after the 31st, and has every month.
    await expect(transfer.getByLabel("Happens: day").getByRole("option").last()).toHaveText("on the last day");
    await transfer.getByLabel("Happens: day").selectOption({ label: "on the last day" });
    await lastWritten(page, "transfer", { recurrence: "*-*/6-last" });
    await expect(transfer.getByText("In June and December. Next: 31 Dec 2026, 30 Jun 2027, 31 Dec 2027.")).toBeVisible();
    await expect(transfer.getByText(/are skipped/)).toBeHidden();
    await happens.selectOption("monthly");
    await lastWritten(page, "transfer", { recurrence: "*-*-last" });
    await expect(transfer.getByText("Next: 31 Dec 2026, 31 Jan 2027, 28 Feb 2027.")).toBeVisible();
    await happens.selectOption("yearly");
    await transfer.getByLabel("Happens: month").selectOption("5");
    await transfer.getByLabel("Happens: day").selectOption("17");
    await lastWritten(page, "transfer", { recurrence: "*-05-17" });
    await happens.selectOption("once");
    await transfer.getByLabel("Happens: date").fill("2027-08-02");
    await lastWritten(page, "transfer", { recurrence: "2027-08-02" });
    await expect(transfer.getByText("On 2 Aug 2027.")).toBeVisible();
    await happens.selectOption("typed");
    // Every tenth day of June in the years that two divides.
    await type(transfer.getByLabel("Happens: pattern"), "*/2-06-*/10");
    await lastWritten(page, "transfer", { recurrence: "*/2-06-*/10" });
    await expect(transfer.getByText("Next: 10 Jun 2028, 20 Jun 2028, 30 Jun 2028.")).toBeVisible();

    // A date, and a switch.
    await field(transfer, "Start").fill("2026-02-01");
    await lastWritten(page, "transfer", { start: "2026-02-01" });
    await field(transfer, "Active").uncheck();
    await lastWritten(page, "transfer", { disabled: true });

    // A rate that may be uncertain, and a date that may be left out.
    const growth = group(page, "A growth model");
    await shown(field(growth, "Growth a year")).toBe("7");
    await type(field(growth, "Growth a year"), "uniform(5; 9,5)");
    await lastWritten(page, "growth", { rate: "uniform(0.05,0.095)" });
    await type(field(growth, "Volatility a year"), "12,5");
    await lastWritten(page, "growth", { volatility: "0.125" });
    await field(growth, "Model").selectOption("fixed");
    await lastWritten(page, "growth", { model: "fixed" });
    await field(growth, "End").fill("2030-01-01");
    await lastWritten(page, "growth", { end: "2030-01-01" });
    await growth.getByRole("button", { name: "End: no date" }).click();
    await lastWritten(page, "growth", { end: "" });

    // An amount that is one number and may be left empty, and a pattern that was never set.
    const account = group(page, "An account");
    await field(account, "Account type").selectOption({ label: "Uncategorized" });
    await lastWritten(page, "account", { accountType: null });
    await type(field(account, "Upper limit"), "100 000");
    await lastWritten(page, "account", { upperLimit: 100000 });
    await type(field(account, "Upper limit"), "");
    await lastWritten(page, "account", { upperLimit: null });
    await type(field(account, "Upper limit"), "250k");
    await expect(account.getByRole("alert")).toContainText("That isn’t an amount.");
    await type(field(account, "Upper limit"), "50000*5");
    await lastWritten(page, "account", { upperLimit: 250000 });
    // A pattern that may be left out is never while it is empty, and never again stores the empty text.
    await expect(field(account, "Growth is paid out")).toHaveValue("never");
    await expect(field(account, "Growth is paid out").getByRole("option")).toHaveText(["Never", "Every day", "Every month", "Every few months", "Every year", "As a pattern"]);
    await field(account, "Growth is paid out").selectOption("monthly");
    await lastWritten(page, "account", { payoutPattern: "*-*-31" });
    await field(account, "Growth is paid out").selectOption("never");
    await lastWritten(page, "account", { payoutPattern: "" });
    await field(account, "Growth is paid out").selectOption("yearly");
    await lastWritten(page, "account", { payoutPattern: "*-12-31" });
    // One that has to be there has no such choice.
    await expect(field(transfer, "Happens").getByRole("option", { name: "Never" })).toHaveCount(0);
    await field(account, "ISK").check();
    await lastWritten(page, "account", { isk: true });

    // The kommun and its församling, from Skatteverket's lists.
    const salary = group(page, "A salary");
    await field(salary, "Kommun").selectOption("NORDVIK");
    await lastWritten(page, "salary", { kommun: "NORDVIK" });
    await field(salary, "Församling").selectOption("SJÖBY");
    await lastWritten(page, "salary", { forsamling: "SJÖBY" });
    // Another kommun doesn't have that församling.
    await field(salary, "Kommun").selectOption("ÄLVBY");
    await lastWritten(page, "salary", { kommun: "ÄLVBY", forsamling: "" });

    // A link, notes, and a currency.
    const bill = group(page, "A bill");
    await type(field(bill, "Link"), "example.com/invoice");
    await lastWritten(page, "bill", { url: "https://example.com/invoice" });
    await expect(bill.getByRole("link", { name: "Link: open" })).toHaveAttribute("href", "https://example.com/invoice");
    await type(field(bill, "Notes"), "Paid by card.\nLook at it again in March.");
    await lastWritten(page, "bill", { notes: "Paid by card.\nLook at it again in March." });
    const billAmount = group(page, "A bill’s amount");
    await expect(billAmount.locator(".field-unit")).toHaveText("€");
    await field(billAmount, "Currency").selectOption("USD");
    await lastWritten(page, "billAmount", { currency: "USD" });
    await expect(billAmount.locator(".field-unit")).toHaveText("$");
    await type(field(billAmount, "Amount"), "12,50");
    await lastWritten(page, "billAmount", { amount: "12.5" });
    await field(billAmount, "Each").selectOption("yearly");
    await lastWritten(page, "billAmount", { period: "yearly" });

    // After loading the page again, every field shows what was stored.
    await page.reload();
    await shown(field(transfer, "Percentage")).toBe("12,5");
    await field(transfer, "Amount is").selectOption("fixed");
    await shown(amount).toBe("uniform(2 000; 3 000,5)");
    await shown(field(transfer, "Priority")).toBe("3");
    await expect(field(transfer, "From")).toHaveValue("");
    await expect(field(transfer, "Category")).toHaveValue("");
    await expect(happens).toHaveValue("typed");
    await expect(transfer.getByLabel("Happens: pattern")).toHaveValue("*/2-06-*/10");
    await expect(field(transfer, "Start")).toHaveValue("2026-02-01");
    await expect(field(transfer, "Active")).not.toBeChecked();
    await shown(field(growth, "Growth a year")).toBe("uniform(5; 9,5)");
    await shown(field(growth, "Volatility a year")).toBe("12,5");
    await expect(field(growth, "Model")).toHaveValue("fixed");
    await expect(field(growth, "End")).toHaveValue("");
    await expect(field(account, "Account type")).toHaveValue("");
    await shown(field(account, "Upper limit")).toBe("250 000");
    await expect(field(account, "Growth is paid out")).toHaveValue("yearly");
    await expect(account.getByLabel("Growth is paid out: month")).toHaveValue("12");
    await expect(field(account, "ISK")).toBeChecked();
    await expect(field(salary, "Kommun")).toHaveValue("ÄLVBY");
    await expect(field(salary, "Församling")).toHaveValue("");
    await expect(field(bill, "Link")).toHaveValue("https://example.com/invoice");
    await expect(field(bill, "Notes")).toHaveValue("Paid by card.\nLook at it again in March.");
    await expect(field(billAmount, "Currency")).toHaveValue("USD");
    await shown(field(billAmount, "Amount")).toBe("12,5");
    await expect(field(billAmount, "Each")).toHaveValue("yearly");
  });

  test("in an Event a date is days after it, and moving in and out keeps the days", async ({ page }) => {
    await samples(page);
    const inEvent = group(page, "A transfer in an Event");

    // Once, 20 days after the Event of 1 March 2027.
    await expect(field(inEvent, "Happens")).toHaveValue("once");
    const when = field(inEvent, "When");
    await expect(when).toHaveValue("+20");
    await expect(inEvent.getByText("21 Mar 2027, 20 days after Sample event")).toBeVisible();
    await type(when, "-5");
    await lastWritten(page, "transfer", { onceOffset: -5 });
    await expect(inEvent.getByText("24 Feb 2027, 5 days before Sample event")).toBeVisible();
    // Or picked as the date it comes to.
    await inEvent.getByLabel("When, as a date").fill("2027-03-11");
    await lastWritten(page, "transfer", { onceOffset: 10 });
    await expect(when).toHaveValue("+10");

    const start = field(inEvent, "Start");
    await expect(start).toHaveValue("+0");
    await expect(inEvent.getByText("1 Mar 2027, the day of Sample event")).toBeVisible();
    await type(start, "7");
    await lastWritten(page, "transfer", { startOffset: 7 });
    await expect(start).toHaveValue("+7");

    // Something that comes again has a pattern, and no days. Once again is the Event's own day.
    await field(inEvent, "Happens").selectOption("monthly");
    await lastWritten(page, "transfer", { recurrence: "*-*-31", onceOffset: null });
    await field(inEvent, "Happens").selectOption("once");
    await lastWritten(page, "transfer", { recurrence: "", onceOffset: 0 });
    await type(when, "+10");
    await lastWritten(page, "transfer", { onceOffset: 10 });

    // Out of the Event, the days become the dates they were.
    await field(inEvent, "Event").selectOption({ label: "None (Baseline)" });
    await lastWritten(page, "transfer", { event: null, recurrence: "2027-03-11", onceOffset: null, start: "2027-03-08", startOffset: null });
    await expect(inEvent.getByLabel("Happens: date")).toHaveValue("2027-03-11");
    await expect(start).toHaveValue("2027-03-08");

    // Into it, the dates become days: 1 January 2026 is 424 days before the Event.
    const transfer = group(page, "A transfer");
    await expect(field(transfer, "Start")).toHaveValue("2026-01-01");
    await field(transfer, "Event").selectOption({ label: "Sample event (1 Mar 2027)" });
    await expect.poll(async () => (await written(page)).at(-1)!.fields).toMatchObject({ start: "", startOffset: -424 });
    await expect(field(transfer, "Start")).toHaveValue("-424");
    await expect(transfer.getByText("1 Jan 2026, 424 days before Sample event")).toBeVisible();
    await expect(transfer.getByLabel("Start, as a date")).toHaveValue("2026-01-01");

    await page.reload();
    await expect(field(transfer, "Start")).toHaveValue("-424");
    await expect(field(transfer, "Event")).not.toHaveValue("");
    await expect(field(inEvent, "Event")).toHaveValue("");
    await expect(start).toHaveValue("2027-03-08");
  });

  test("a wrong value says what is wrong, keeps what was typed and stores nothing", async ({ page }) => {
    await samples(page);
    const before = (await written(page)).length;
    const transfer = group(page, "A transfer");
    const wrong = async (within: Locator, input: Locator, text: string, error: string | RegExp) => {
      await type(input, text);
      await expect(within.getByRole("alert").filter({ hasText: error })).toBeVisible();
      await expect(input).toHaveValue(text);
      await expect(input).toHaveAttribute("aria-invalid", "true");
    };
    await wrong(transfer, field(transfer, "Amount"), "500+23*", "That isn’t an amount. Type a number such as 1 234,50, or a sum such as 500+23*1,23.");
    await wrong(transfer, field(transfer, "Name"), "", "This can’t be empty.");
    await wrong(transfer, field(transfer, "Priority"), "1,5", /whole number/);
    await field(transfer, "Happens").selectOption("typed");
    await wrong(transfer, transfer.getByLabel("Happens: pattern"), "the 25th", /pattern/);
    const growth = group(page, "A growth model");
    await wrong(growth, field(growth, "Growth a year"), "normal(7)", "Write normal(usual; spread), with a ; between the two numbers.");
    await wrong(growth, field(growth, "Volatility a year"), "a lot", /percent/);
    const inEvent = group(page, "A transfer in an Event");
    await wrong(inEvent, field(inEvent, "Start"), "soon", /days/);

    // The helper says it too, and stays open.
    await growth.getByRole("button", { name: "Growth a year: exact, about or between" }).click();
    const sure = growth.getByRole("group", { name: "Growth a year: how sure" });
    await sure.getByRole("button", { name: "Between" }).click();
    await sure.getByLabel("Lowest").fill("9");
    await sure.getByLabel("Highest").fill("5");
    await sure.getByRole("button", { name: "Use this" }).click();
    await expect(sure.getByRole("alert")).toHaveText("uniform(lowest; highest) needs the lowest below the highest.");

    // Typing on takes the error away, and what is right is stored.
    await field(transfer, "Amount").fill("500+23*2");
    await expect(transfer.getByRole("alert").filter({ hasText: "That isn’t an amount." })).toBeHidden();
    expect((await written(page)).length).toBe(before);
    await field(transfer, "Amount").blur();
    await lastWritten(page, "transfer", { amount: "546" });
    expect((await written(page)).length).toBe(before + 1);

    // What was wrong was never stored.
    await page.reload();
    await expect(field(transfer, "Name")).toHaveValue("Sample transfer");
    await expect(field(transfer, "Priority")).toHaveValue("");
    await expect(field(transfer, "Happens")).toHaveValue("monthly");
    await shown(field(growth, "Growth a year")).toBe("7");
    await expect(field(inEvent, "Start")).toHaveValue("+0");
  });

  test("deleting an account takes what depends on it along, and Undo brings it all back", async ({ page }) => {
    await samples(page);
    const salary = group(page, "A salary");
    await page.getByRole("button", { name: "Delete the account" }).click();
    const toast = page.locator(".toast");
    await expect(toast).toContainText("Sample checking is deleted, with 2 balances and 2 transfers");
    // Its transfers are gone. The salary stays, without an account to be paid to.
    await expect(group(page, "A transfer")).toBeHidden();
    await expect(group(page, "A transfer in an Event")).toBeHidden();
    await expect(group(page, "An account")).toBeHidden();
    await expect(salary).toBeVisible();
    await expect(group(page, "A growth model")).toBeVisible();

    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(group(page, "An account")).toBeVisible();
    await expect(field(group(page, "A transfer"), "From")).not.toHaveValue("");
    await expect(group(page, "A transfer in an Event")).toBeVisible();
    await page.reload();
    await expect(group(page, "An account")).toBeVisible();
    await shown(field(group(page, "A transfer"), "Amount")).toBe("2 500");
    await expect(field(group(page, "A transfer"), "From")).not.toHaveValue("");

    // Without Undo it stays deleted.
    await page.getByRole("button", { name: "Delete the account" }).click();
    await expect(group(page, "A transfer")).toBeHidden();
    await page.reload();
    await expect(salary).toBeVisible();
    await expect(group(page, "A transfer")).toBeHidden();
    await expect(group(page, "An account")).toBeHidden();
  });

  test("the message about a deleted account stays ten seconds, and longer while the pointer or the focus is on it", async ({ page }) => {
    await samples(page, "own");
    const toast = page.locator(".toast");
    const undo = toast.getByRole("button", { name: "Undo" });
    const after = (seconds: number) => page.clock.runFor(seconds * 1000);
    await page.clock.pauseAt(new Date(NOW.getTime() + 60_000));
    await page.getByRole("button", { name: "Delete the account" }).click();
    await expect(toast).toContainText("Sample checking is deleted, with 2 balances and 2 transfers");
    // A finger finds the button.
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await after(9.5);
    await expect(toast).toBeVisible();

    // It waits for someone who is reading it, and then has all its time again.
    await toast.hover();
    await after(15);
    await expect(toast).toBeVisible();
    await page.mouse.move(0, 0);
    await after(9.5);
    await expect(toast).toBeVisible();
    // The same for someone who got to its button with the keyboard.
    await undo.focus();
    await after(15);
    await expect(toast).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(toast).toBeHidden();
    await expect(group(page, "An account")).toBeVisible();

    // Left alone, it goes.
    await page.getByRole("button", { name: "Delete the account" }).click();
    await expect(toast).toBeVisible();
    await after(9.5);
    await expect(toast).toBeVisible();
    await after(1);
    await expect(toast).toBeHidden();
  });

  test("a message that the pointer was left on goes after a minute, so that a new version of the app isn't kept waiting", async ({ page }) => {
    await samples(page, "own");
    const toast = page.locator(".toast");
    await page.clock.pauseAt(new Date(NOW.getTime() + 60_000));
    await page.getByRole("button", { name: "Delete the account" }).click();
    await toast.hover();
    await page.clock.runFor(59_000);
    await expect(toast).toBeVisible();
    await page.clock.runFor(2000);
    await expect(toast).toBeHidden();
  });

  test("the dated parts of something are a list that is added to, edited in and deleted from", async ({ page }) => {
    await samples(page);
    const salary = group(page, "A salary");
    const amounts = salary.getByRole("list", { name: "Salary amounts" }).getByRole("listitem");
    await expect(amounts).toHaveCount(3);
    // In the order of their days, with what applies on the last day of 2026 marked.
    await expect(amounts.nth(0)).toContainText("From 1 Jan 2025");
    await expect(amounts.nth(0)).toContainText("Earlier");
    for (const text of ["From 1 Apr 2026", "42 000 kr", "Applies today"]) await expect(amounts.nth(1)).toContainText(text);
    for (const text of ["From 1 Apr 2027", "about 45 000 kr", "Later"]) await expect(amounts.nth(2)).toContainText(text);

    // A new one needs its amount, and opens once it is made.
    await salary.getByRole("button", { name: "New amount" }).click();
    const sheet = page.getByRole("dialog", { name: "New amount" });
    await expect(sheet.getByRole("button", { name: "Add" })).toBeDisabled();
    await expect(sheet.getByLabel("From")).toHaveValue("2026-12-31");
    await field(sheet, "Amount a month").fill("43 000+500");
    await sheet.getByLabel("From").fill("2026-10-01");
    await sheet.getByRole("button", { name: "Add" }).click();
    await expect(sheet).toBeHidden();
    await expect(amounts).toHaveCount(4);
    await expect.poll(async () => (await written(page)).at(-1)!.fields).toMatchObject({ amount: "43500", start: "2026-10-01" });
    const fresh = amounts.nth(2);
    await expect(fresh).toContainText("Applies today");
    await expect(fresh.getByRole("button", { expanded: true })).toBeVisible();
    await shown(field(fresh, "Amount a month")).toBe("43 500");

    // Its fields save by themselves, and the list follows.
    await fresh.getByLabel("From").fill("2027-06-01");
    await lastWritten(page, "salaryAmount", { start: "2027-06-01" });
    for (const text of ["From 1 Jun 2027", "43 500 kr", "Later"]) await expect(amounts.nth(3)).toContainText(text);
    await expect(amounts.nth(1)).toContainText("Applies today");

    // Deleting it offers Undo.
    await amounts.nth(3).getByRole("button", { name: "Delete" }).click();
    await expect(amounts).toHaveCount(3);
    await expect(page.locator(".toast")).toContainText("The amount is deleted");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await expect(amounts).toHaveCount(4);
    await page.reload();
    await expect(amounts).toHaveCount(4);
  });

  test("someone who may only view can read every field and change none", async ({ browser }) => {
    const context = await browser.newContext();
    const first = await context.newPage();
    // Without a clock that stands still: signing in waits for the page to open again, which such a clock hides.
    await kommuner(first);
    await startEmpty(first);
    await first.goto("/more/sharing");
    await type(first.getByLabel("Name of the economy"), "Home");
    await first.goto("/more/fields");
    await first.getByRole("button", { name: "Make samples" }).click();
    await expect(group(first, "A transfer")).toBeVisible();
    // The economy, its name and the 17 samples are stored on the device before it is closed.
    await expect.poll(async () => (await written(first)).length).toBe(19);
    await first.close();
    const owner = await signIn(context, unique("Anna"));
    await synced(owner);
    await owner.goto("/more/sharing");
    await owner.getByLabel("Access for the invited").selectOption("viewer");
    await owner.getByRole("button", { name: "Invite someone" }).click();
    const link = await owner.getByLabel("Invitation link").inputValue();

    const viewer = await signIn(browser, unique("Bert"), new URL(link).pathname);
    await viewer.getByRole("button", { name: "Join Home" }).click();
    await expect(viewer.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    await kommuner(viewer);
    await viewer.goto("/more/fields");
    const transfer = group(viewer, "A transfer");
    await shown(field(transfer, "Amount")).toBe("2 500");
    // Every field is there to read, and none can be changed.
    const controls = viewer.locator("main").locator("input, select, textarea");
    expect(await controls.count()).toBeGreaterThan(30);
    expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
    for (const name of ["Make samples", "Delete the account", "New amount", "Amount: exact, about or between"]) {
      await expect(viewer.getByRole("button", { name })).toBeHidden();
    }
    // Nor in a list of dated parts.
    await group(viewer, "A salary").getByRole("list", { name: "Salary amounts" }).getByRole("button").first().click();
    await expect(field(group(viewer, "A salary"), "Amount a month")).toBeDisabled();
    await expect(group(viewer, "A salary").getByRole("button", { name: "Delete" })).toBeHidden();

    // As an editor, the same fields can be changed.
    await owner.getByLabel(/^Access for Bert/).selectOption("editor");
    await expect(field(transfer, "Amount")).toBeEnabled();
    await type(field(transfer, "Amount"), "2 600");
    await synced(viewer);
    await owner.goto("/more/fields");
    await shown(field(group(owner, "A transfer"), "Amount")).toBe("2 600");
  });
}

kit();

test("on a phone, an amount has keys for a sum above the keyboard", async ({ page }) => {
  // A phone's keyboard, which a test browser doesn't have: it covers the bottom of what is seen.
  await page.addInitScript(() => {
    const seen = Object.assign(new EventTarget(), { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
    Object.defineProperty(window, "visualViewport", { get: () => seen });
    (window as unknown as { keyboard: (height: number) => void }).keyboard = (height) => {
      seen.height = innerHeight - height;
      seen.dispatchEvent(new Event("resize"));
    };
  });
  const keyboard = (height: number) => page.evaluate((h) => (window as unknown as { keyboard: (height: number) => void }).keyboard(h), height);
  await samples(page);
  const transfer = group(page, "A transfer");
  const amount = field(transfer, "Amount");
  await expect(amount).toHaveAttribute("inputmode", "decimal");
  const keys = transfer.getByRole("group", { name: "Signs" });
  await amount.focus();
  await expect(keys).toBeHidden();
  await keyboard(300);
  await expect(keys).toBeVisible();
  // They stand right above the keyboard, and are large enough for a thumb.
  const box = (await keys.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(page.viewportSize()!.height - 300);
  for (const key of await keys.getByRole("button").all()) expect((await key.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await amount.fill("500");
  await keys.getByRole("button", { name: "Plus" }).click();
  await amount.pressSequentially("23");
  await keys.getByRole("button", { name: "Times" }).click();
  await amount.pressSequentially("2");
  await expect(amount).toHaveValue("500+23*2");
  // Tapping a key doesn't leave the field, so nothing is stored until it is left.
  await expect(amount).toBeFocused();
  await keys.getByRole("button", { name: "Keyboard with letters" }).click();
  await expect(amount).toHaveAttribute("inputmode", "text");
  await amount.blur();
  await lastWritten(page, "transfer", { amount: "546" });
  await expect(keys).toBeHidden();
});

test("an amount whose stored text would be longer than its field takes is refused by the field", async ({ page }) => {
  await samples(page);
  const transfer = group(page, "A transfer");
  const edits = (await written(page)).length;
  // A number of 201 digits, and a rate of as many.
  await type(field(transfer, "Amount"), "1e200");
  await expect(transfer.getByRole("alert")).toHaveText("That number is too long to keep.");
  await expect(field(transfer, "Amount")).toHaveValue("1e200");
  const growth = group(page, "A growth model");
  await type(field(growth, "Growth a year"), "1e202");
  await expect(growth.getByRole("alert")).toHaveText("That number is too long to keep.");
  expect((await written(page)).length).toBe(edits);
  await type(field(transfer, "Amount"), "1e20");
  await lastWritten(page, "transfer", { amount: "100000000000000000000" });
});

test("the kit’s screen is there on the computer that builds the app", async ({ page }) => {
  // The tests run on localhost, in Node and in Cloudflare's runtime.
  expect(["localhost", "127.0.0.1"]).toContain(new URL(test.info().project.use.baseURL!).hostname);
  await startEmpty(page);
  await page.goto("/more/fields");
  await expect(page.getByRole("heading", { level: 1, name: "Field kit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Make samples" })).toBeVisible();
});

test.describe("where real data lives", () => {
  // The same server under another name, which only this test's browser knows. Its service worker would ask the real network for it.
  const ELSEWHERE = "https://pefi.example";
  test.use({ serviceWorkers: "block" });

  test("the kit’s screen isn’t there, and nothing makes samples", async ({ page, baseURL }) => {
    await page.route(`${ELSEWHERE}/**`, async (route) => {
      const response = await route.fetch({ url: route.request().url().replace(ELSEWHERE, baseURL!) });
      await route.fulfill({ response });
    });
    await page.goto(`${ELSEWHERE}/`);
    await page.getByRole("button", { name: "Start empty" }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await page.goto(`${ELSEWHERE}/more/fields`);
    await expect(page.getByRole("heading", { level: 1, name: "Not here" })).toBeVisible();
    await expect(page.getByText("This page doesn’t exist.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Make samples" })).toHaveCount(0);
    expect(await written(page)).toEqual(expect.not.arrayContaining([expect.objectContaining({ type: "account" })]));
    // The rest of More is as everywhere.
    await page.goto(`${ELSEWHERE}/more/categories`);
    await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
    // The page may still be fetching, such as the forecast's script. What the test's end cuts off is none of its business.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});

test("on a phone, everything to tap in a field is at least 44 px high", async ({ page }) => {
  await samples(page);
  await group(page, "A salary").getByRole("button", { name: /Applies today/ }).click();
  await group(page, "A transfer").getByRole("button", { name: "Amount: exact, about or between" }).click();
  const small = await page.locator("main").locator("input, select, textarea, button, a.button").evaluateAll((all) =>
    all
      .map((control) => {
        // A switch is tapped by its whole line.
        const target = control.matches("[role=switch], [type=color]") ? (control.closest(".field, label") ?? control) : control;
        return { name: control.getAttribute("aria-label") ?? control.id ?? control.textContent, height: target.getBoundingClientRect().height };
      })
      .filter((control) => control.height > 0 && control.height < 44),
  );
  expect(small).toEqual([]);
});

test.describe("in a wide window", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  kit();

  test("the fields of one thing stand next to each other", async ({ page }) => {
    await samples(page);
    const transfer = group(page, "A transfer");
    const [name, from] = [(await field(transfer, "Name").boundingBox())!, (await field(transfer, "From").boundingBox())!];
    expect(from.y).toBe(name.y);
    expect(from.x).toBeGreaterThan(name.x + name.width);
  });
});
