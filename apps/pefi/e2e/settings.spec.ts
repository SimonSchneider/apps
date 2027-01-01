// The settings under More: account types, categories, Special Dates, yearly
// parameters, the currency with its rates, the forecast's settings and the
// export.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { lastWritten, places, signIn, startEmpty, synced, unique, written } from "./helpers.ts";

/** The last day of 2026, at noon. */
const NOW = new Date(2026, 11, 31, 12);

const field = (within: Locator | Page, label: string): Locator => within.getByLabel(label, { exact: true });
const rows = (page: Page, list: string): Locator => page.getByRole("list", { name: list }).getByRole("listitem");
const toast = (page: Page): Locator => page.locator(".toast");

/** Types into a field and leaves it, which is what saves it. */
async function type(input: Locator, text: string): Promise<void> {
  await input.fill(text);
  await input.blur();
}

/** What a field shows, with plain spaces for the ones that numbers are grouped by. */
const shown = (input: Locator) => expect.poll(async () => (await input.inputValue()).replace(/\s/g, " "));

/** Opens a settings screen from More, in a new economy. */
async function open(page: Page, name: string): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await startEmpty(page);
  await places(page).getByRole("link", { name: "More" }).click();
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** Makes the field kit's samples: an account in an account type, a transfer in a category, and more. */
async function makeSamples(page: Page): Promise<void> {
  await page.goto("/more/fields");
  await page.getByRole("button", { name: "Make samples" }).click();
  await expect(page.getByRole("region", { name: "A transfer", exact: true })).toBeVisible();
}

const rateUrl = (from: string, to: string) => `https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`;

/**
 * Stands in for the rate server, with made-up rates by the two currencies,
 * such as EURSEK. It notes what it was asked, and answers 404 for a pair it
 * doesn't have.
 */
async function rateServer(page: Page, rates: Record<string, number>, asked: string[] = []): Promise<string[]> {
  await page.unroute("https://api.frankfurter.dev/**");
  await page.route("https://api.frankfurter.dev/**", (route) => {
    const url = new URL(route.request().url());
    asked.push(route.request().url());
    const [base, to] = [url.searchParams.get("base")!, url.searchParams.get("symbols")!];
    const rate = rates[base + to];
    const headers = { "access-control-allow-origin": "*" };
    if (rate === undefined) return route.fulfill({ status: 404, contentType: "application/json", headers, body: '{"message":"not found"}' });
    return route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ amount: 1, base, date: "2026-12-30", rates: { [to]: rate } }) });
  });
  return asked;
}

function screens(): void {
  test("More leads to every settings screen and back", async ({ page }) => {
    await rateServer(page, {});
    await startEmpty(page);
    await places(page).getByRole("link", { name: "More" }).click();
    for (const name of ["Account types", "Categories", "Special Dates", "Yearly parameters", "Currency", "Forecast settings", "Export"]) {
      await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await expect(places(page).locator("[aria-current]")).toHaveText("More");
      await page.getByRole("link", { name: "Back", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
    }
    await expect(page.getByText("Not built yet")).toHaveCount(0);
  });

  test("an account type is made, named, colored and deleted, and Undo gives the accounts theirs back", async ({ page }) => {
    await open(page, "Account types");
    await expect(page.getByText("No account types yet.")).toBeVisible();

    // A new one needs its name.
    await page.getByRole("button", { name: "Add an account type" }).click();
    const sheet = page.getByRole("dialog", { name: "New account type" });
    await expect(sheet.getByRole("button", { name: "Add" })).toBeDisabled();
    await field(sheet, "Name").fill("Savings");
    await sheet.getByRole("button", { name: "Teal" }).click();
    await sheet.getByRole("button", { name: "Add" }).click();
    await expect(sheet).toBeHidden();
    await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "accountType", fields: { name: "Savings", color: "#00b894" } });

    // It opens, and its fields save by themselves.
    const types = rows(page, "Account types");
    await expect(types).toHaveCount(1);
    await expect(types.first()).toContainText("Not used");
    const name = field(types.first(), "Name");
    await expect(name).toHaveValue("Savings");
    await name.fill("Buffer");
    await name.press("Enter");
    await lastWritten(page, "accountType", { name: "Buffer" });
    await expect(types.first().getByRole("button", { expanded: true })).toContainText("Buffer");
    await expect(types.first().getByRole("button", { name: "Teal" })).toHaveAttribute("aria-pressed", "true");
    await types.first().getByRole("button", { name: "Automatic" }).click();
    await lastWritten(page, "accountType", { color: "" });
    await types.first().getByLabel("Color: another color").fill("#123456");
    await lastWritten(page, "accountType", { color: "#123456" });

    // A name can't be empty: it says so, keeps what was typed, and stores nothing.
    await type(name, "");
    await expect(types.first().getByRole("alert")).toHaveText("This can’t be empty.");
    await expect(name).toHaveValue("");
    await page.reload();
    await expect(types.first()).toContainText("Buffer");

    // One that accounts are in says how many. Deleting it leaves them without, and Undo gives it back.
    await makeSamples(page);
    await page.goto("/more/account-types");
    await expect(types).toHaveCount(2);
    const sample = types.filter({ hasText: "Sample type" });
    await expect(sample).toContainText("1 account");
    await sample.getByRole("button", { name: /Sample type/ }).click();
    await sample.getByRole("button", { name: "Delete this account type", exact: true }).click();
    await expect(toast(page)).toContainText("Sample type is deleted, and 1 account is now Uncategorized");
    await expect(types).toHaveCount(1);
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(sample).toContainText("1 account");
    await page.reload();
    await expect(sample).toContainText("1 account");

    // Without Undo, the account is Uncategorized.
    await sample.getByRole("button", { name: /Sample type/ }).click();
    await sample.getByRole("button", { name: "Delete" }).click();
    await expect(types).toHaveCount(1);
    await page.goto("/more/fields");
    await expect(field(page.getByRole("region", { name: "An account" }), "Account type")).toHaveValue("");
  });

  test("a category is made and deleted, and Undo gives the entries theirs back", async ({ page }) => {
    await open(page, "Categories");
    await expect(page.getByText("No categories yet.")).toBeVisible();
    await page.getByRole("button", { name: "Add a category" }).click();
    const sheet = page.getByRole("dialog", { name: "New category" });
    await field(sheet, "Name").fill("Food");
    // Enter adds, as the button does.
    await field(sheet, "Name").press("Enter");
    await expect(sheet).toBeHidden();
    await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "category", fields: { name: "Food", color: "" } });
    const categories = rows(page, "Categories");
    await expect(categories.first()).toContainText("Not used");

    await makeSamples(page);
    await page.goto("/more/categories");
    const sample = categories.filter({ hasText: "Sample category" });
    await expect(sample).toContainText("1 entry");
    await sample.getByRole("button", { name: /Sample category/ }).click();
    await sample.getByRole("button", { name: "Orange" }).click();
    await lastWritten(page, "category", { color: "#f47230" });
    await sample.getByRole("button", { name: "Delete this category", exact: true }).click();
    await expect(toast(page)).toContainText("Sample category is deleted, and 1 entry has no category now");
    await expect(categories).toHaveCount(1);
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(sample).toContainText("1 entry");
    const category = field(page.getByRole("region", { name: "A transfer", exact: true }), "Category");
    await page.goto("/more/fields");
    await expect(category).not.toHaveValue("");

    // Without Undo, the transfer has none.
    await page.goto("/more/categories");
    await sample.getByRole("button", { name: /Sample category/ }).click();
    await sample.getByRole("button", { name: "Delete" }).click();
    await expect(categories).toHaveCount(1);
    await page.goto("/more/fields");
    await expect(category).toHaveValue("");
  });

  test("a Special Date is made, moved and deleted", async ({ page }) => {
    await open(page, "Special Dates");
    await expect(page.getByText("No Special Dates yet. Without one, the overview has no forecast.")).toBeVisible();
    await page.getByRole("button", { name: "Add a Special Date" }).click();
    const sheet = page.getByRole("dialog", { name: "New Special Date" });
    const add = sheet.getByRole("button", { name: "Add" });
    await field(sheet, "Name").fill("Retirement");
    // It needs its date too.
    await expect(add).toBeDisabled();
    await field(sheet, "Date").fill("2055-03-01");
    await sheet.getByRole("button", { name: "Purple" }).click();
    await add.click();
    await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "specialDate", fields: { name: "Retirement", date: "2055-03-01", color: "#6a4ce2" } });

    const dates = rows(page, "Special Dates");
    await expect(dates.first()).toContainText("Retirement");
    await expect(dates.first()).toContainText("1 Mar 2055, in 28 years");
    await field(dates.first(), "Date").fill("2041-06-01");
    await lastWritten(page, "specialDate", { date: "2041-06-01" });
    await expect(dates.first()).toContainText("1 Jun 2041");
    await type(field(dates.first(), "Name"), "Loan paid");
    await lastWritten(page, "specialDate", { name: "Loan paid" });

    await page.reload();
    await expect(dates.first()).toContainText("Loan paid");
    await dates.first().getByRole("button", { name: /Loan paid/ }).click();
    await expect(field(dates.first(), "Date")).toHaveValue("2041-06-01");
    await dates.first().getByRole("button", { name: "Delete this Special Date", exact: true }).click();
    await expect(toast(page)).toContainText("Loan paid is deleted");
    await expect(page.getByText("No Special Dates yet.")).toBeVisible();
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(dates).toHaveCount(1);
  });

  test("the yearly parameters are typed in once a year, starting from last year’s", async ({ page }) => {
    await open(page, "Yearly parameters");
    await expect(page.getByText("No yearly parameters yet. Until there are, each of them counts as 0.")).toBeVisible();
    await page.getByRole("button", { name: "Add a year" }).click();
    const sheet = page.getByRole("dialog", { name: "New year" });
    await expect(field(sheet, "From")).toHaveValue("2026-01-01");
    await field(sheet, "Inkomstbasbelopp").fill("83 400");
    await field(sheet, "Prisbasbelopp").fill("59 200");
    await field(sheet, "Schablonränta").fill("3,55");
    await field(sheet, "ISK fribelopp").fill("150 000*2");
    await sheet.getByRole("button", { name: "Add" }).click();
    await expect(sheet).toBeHidden();
    // The rate is typed as percent and stored as a fraction.
    const made = (await written(page)).at(-1)!;
    expect(made).toMatchObject({ type: "yearlyParams", fields: { start: "2026-01-01", inkomstbasbelopp: 83400, prisbasbelopp: 59200, iskFribelopp: 300000 } });
    expect(made.fields["schablonranta"]).toBeCloseTo(0.0355, 12);

    const years = rows(page, "Yearly parameters");
    for (const text of ["From 1 Jan 2026", "PBB 59 200 kr", "IBB 83 400 kr", "Applies today"]) await expect(years.first()).toContainText(text);
    // Each number says what it is for.
    await expect(years.first().getByText("Föräldrapenning, sick pay and VAB count a salary up to 10 prisbasbelopp a year.")).toBeVisible();
    await expect(years.first().getByText(/The tax on an ISK is 30\s% of this rate.* Now 1,065\s% a year\./)).toBeVisible();
    // The rule as Skatteverket has it, in its words.
    await expect(years.first().getByText(/a fourth of what the account is worth at the start of each quarter and of what is paid in during the year/)).toBeVisible();
    await expect(years.first().getByText(/^The skattefri grundnivå: what comes off an ISK’s kapitalunderlag before the tax, once a year\./)).toBeVisible();
    await type(field(years.first(), "Schablonränta"), "2,5");
    await lastWritten(page, "yearlyParams", { schablonranta: 0.025 });
    await type(field(years.first(), "Prisbasbelopp"), "59 200 kr or so");
    await expect(years.first().getByRole("alert")).toContainText("That isn’t an amount.");
    await expect(field(years.first(), "Prisbasbelopp")).toHaveValue("59 200 kr or so");
    await type(field(years.first(), "Prisbasbelopp"), "58 800");
    await lastWritten(page, "yearlyParams", { prisbasbelopp: 58800 });

    // The next year starts from these.
    await page.getByRole("button", { name: "Add a year" }).click();
    await expect(sheet.getByText("The numbers are those of the latest year. Change the ones that are new.")).toBeVisible();
    await expect(field(sheet, "From")).toHaveValue("2027-01-01");
    await shown(field(sheet, "Inkomstbasbelopp")).toBe("83 400");
    await shown(field(sheet, "Schablonränta")).toBe("2,5");
    await field(sheet, "Prisbasbelopp").fill("60 100");
    await sheet.getByRole("button", { name: "Add" }).click();
    await expect(years).toHaveCount(2);
    for (const text of ["From 1 Jan 2027", "PBB 60 100 kr", "Later"]) await expect(years.nth(1)).toContainText(text);
    await expect(years.first()).toContainText("Applies today");

    await page.reload();
    await expect(years).toHaveCount(2);
    await years.nth(1).getByRole("button", { name: /From 1 Jan 2027/ }).click();
    await shown(field(years.nth(1), "ISK fribelopp")).toBe("300 000");
    await years.nth(1).getByRole("button", { name: "Delete this year", exact: true }).click();
    await expect(toast(page)).toContainText("The year from 1 Jan 2027 is deleted");
    await expect(years).toHaveCount(1);
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(years).toHaveCount(2);
  });

  test("rates are fetched, stored with their day, and can be typed by hand when that fails", async ({ page }) => {
    // The server has no rate for the pound.
    const asked = await rateServer(page, { EURSEK: 11.4725, USDSEK: 10.512 });
    await open(page, "Currency");
    await expect(field(page, "Default Currency")).toHaveValue("SEK");
    const [eur, usd, gbp] = ["EUR", "USD", "GBP"].map((code) => field(page, `1 ${code} costs`)) as [Locator, Locator, Locator];
    await shown(eur).toBe("11,4725");
    await shown(usd).toBe("10,512");
    await expect(page.getByText("The rate of 30 Dec 2026.")).toHaveCount(2);
    // It asks as pefigo does, once for each currency.
    expect([...asked].sort()).toEqual([rateUrl("EUR", "SEK"), rateUrl("GBP", "SEK"), rateUrl("USD", "SEK")]);
    const stored = (await written(page)).filter((edit) => edit.type === "rate");
    expect(stored).toHaveLength(2);
    expect(stored).toContainEqual({ type: "rate", fields: { currency: "EUR", rate: 11.4725, date: "2026-12-30", deleted: false } });

    // What failed is said plainly, next to a field that works.
    await expect(page.getByRole("alert")).toHaveText("The rate of GBP couldn’t be fetched. The rate server answered with an error (404). The ones below go on counting, and you can type them by hand.");
    await expect(gbp).toHaveValue("");
    await expect(page.getByText("Without a rate, bills in GBP can’t be counted.")).toBeVisible();
    await type(gbp, "13,5");
    await lastWritten(page, "rate", { currency: "GBP", rate: 13.5, date: "", deleted: false });
    await expect(page.getByText("Typed by hand. It stays until you fetch the rates.")).toBeVisible();

    // A wrong one says so and keeps what was typed.
    await type(eur, "eleven");
    await expect(page.getByRole("alert").filter({ hasText: "That isn’t an amount." })).toBeVisible();
    await expect(eur).toHaveValue("eleven");

    // Opening the screen again fetches those of an earlier day, and leaves the one typed by hand.
    asked.length = 0;
    await page.reload();
    await shown(gbp).toBe("13,5");
    await shown(eur).toBe("11,4725");
    await expect.poll(() => [...asked].sort()).toEqual([rateUrl("EUR", "SEK"), rateUrl("USD", "SEK")]);

    // Without a network, the stored rates stay, and typing still works.
    await page.unroute("https://api.frankfurter.dev/**");
    await page.route("https://api.frankfurter.dev/**", (route) => route.abort());
    await page.getByRole("button", { name: "Fetch the latest rates" }).click();
    await expect(page.getByRole("alert")).toContainText("The rate server couldn’t be reached, or this browser wasn’t allowed to read its answer.");
    await shown(usd).toBe("10,512");
    await type(eur, "11,6");
    await lastWritten(page, "rate", { currency: "EUR", rate: 11.6, date: "", deleted: false });

    // Asking for the latest replaces them all, the ones typed by hand too.
    await rateServer(page, { EURSEK: 11.48, USDSEK: 10.5, GBPSEK: 13.31 });
    await page.getByRole("button", { name: "Fetch the latest rates" }).click();
    await shown(gbp).toBe("13,31");
    await shown(eur).toBe("11,48");
    await expect(page.getByRole("alert")).toBeHidden();
    await expect(page.getByText("The rate of 30 Dec 2026.")).toHaveCount(3);
    await page.reload();
    await shown(gbp).toBe("13,31");
  });

  test("another Default Currency turns the rates around", async ({ page }) => {
    await rateServer(page, { EURSEK: 10, USDSEK: 8 });
    await open(page, "Currency");
    await shown(field(page, "1 EUR costs")).toBe("10");
    await type(field(page, "1 GBP costs"), "12,5");
    await lastWritten(page, "rate", { currency: "GBP", rate: 12.5, date: "", deleted: false });

    // The rate server is away, so the rates in euro are worked out from those in kronor.
    await page.unroute("https://api.frankfurter.dev/**");
    await page.route("https://api.frankfurter.dev/**", (route) => route.abort());
    await field(page, "Default Currency").selectOption("EUR");
    await expect(field(page, "1 EUR costs")).toBeHidden();
    await shown(field(page, "1 SEK costs")).toBe("0,1");
    await shown(field(page, "1 USD costs")).toBe("0,8");
    await shown(field(page, "1 GBP costs")).toBe("1,25");
    await expect(page.locator(".field-unit").first()).toHaveText("€");
    expect(await written(page)).toContainEqual({ type: "economy", fields: { currency: "EUR" } });
    // The screen asks for the rates in euro by itself, a moment after the choice. That has to be over before the server is back, or it is counted below.
    await expect(page.getByRole("alert")).toContainText("The rate server couldn’t be reached");

    // With it back, they are fetched in euro.
    const asked = await rateServer(page, { SEKEUR: 0.0872, USDEUR: 0.9163, GBPEUR: 1.16 });
    await page.getByRole("button", { name: "Fetch the latest rates" }).click();
    await shown(field(page, "1 SEK costs")).toBe("0,0872");
    expect([...asked].sort()).toEqual([rateUrl("GBP", "EUR"), rateUrl("SEK", "EUR"), rateUrl("USD", "EUR")]);
    await page.reload();
    await expect(field(page, "Default Currency")).toHaveValue("EUR");
    await shown(field(page, "1 GBP costs")).toBe("1,16");
  });

  test("the forecast’s samples and days are set, and what isn’t set shows pefigo’s", async ({ page }) => {
    await open(page, "Forecast settings");
    const samples = field(page, "Samples");
    await expect(samples).toHaveValue("");
    await expect(samples).toHaveAttribute("placeholder", /^10\s000$/);
    await type(samples, "5k");
    await lastWritten(page, "economy", { forecastSamples: 5000 });
    await shown(samples).toBe("5 000");
    // Fewer than 100 is too few: it says so and keeps what was typed.
    await type(samples, "50");
    await expect(page.getByRole("alert")).toContainText("100");
    await expect(samples).toHaveValue("50");
    // As in pefigo, a k follows a whole number.
    await type(samples, "2,5k");
    await expect(page.getByRole("alert")).toHaveText("That isn’t a whole number. Type one such as 5000 or 5k.");
    await type(samples, "20k");
    await lastWritten(page, "economy", { forecastSamples: 20000 });

    // The days are date patterns, which never happen just once.
    const reports = field(page, "The forecast reports");
    await expect(reports).toHaveValue("yearly");
    await expect(reports.locator("option")).toHaveText(["Every day", "Every month", "Every few months", "Every year", "As a pattern"]);
    await expect(page.getByText("Next: 1 Jan 2027, 1 Jan 2028, 1 Jan 2029.")).toBeVisible();
    await reports.selectOption("everyN");
    await lastWritten(page, "economy", { forecastInterval: "*-*/3-01" });
    const starts = field(page, "A forecast may start");
    await expect(starts).toHaveValue("daily");
    await starts.selectOption("monthly");
    await page.getByLabel("A forecast may start: day").selectOption("15");
    await lastWritten(page, "economy", { forecastStartDays: "*-*-15" });
    await expect(page.getByText("Next: 15 Jan 2027, 15 Feb 2027, 15 Mar 2027.")).toBeVisible();

    await page.reload();
    await shown(samples).toBe("20 000");
    await expect(reports).toHaveValue("everyN");
    await expect(starts).toHaveValue("monthly");
    await expect(page.getByLabel("A forecast may start: day")).toHaveValue("15");
    // Left empty, the samples are pefigo's 10 000 again.
    await type(samples, "");
    await lastWritten(page, "economy", { forecastSamples: null });
  });

  test("the export says where the file is had, and leads there", async ({ page }) => {
    await open(page, "Export");
    await expect(page.getByText("It needs a backup token, which you make under your account.")).toBeVisible();
    await page.getByRole("link", { name: /^Backup tokens/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  });

  test("someone who may only view sees the settings and can change none", async ({ browser }) => {
    // Without a clock that stands still: signing in waits for the page to open again, which such a clock hides.
    const context = await browser.newContext();
    const first = await context.newPage();
    await rateServer(first, { EURSEK: 11.5, USDSEK: 10.5, GBPSEK: 13.3 });
    await startEmpty(first);
    await first.goto("/more/sharing");
    await type(first.getByLabel("Name of the economy"), "Home");
    const make = async (path: string, button: string, fill: (sheet: Locator) => Promise<void>) => {
      await first.goto(path);
      await first.getByRole("button", { name: button }).click();
      await fill(first.getByRole("dialog"));
      await first.getByRole("dialog").getByRole("button", { name: "Add" }).click();
      await expect(first.getByRole("dialog")).toBeHidden();
    };
    await make("/more/account-types", "Add an account type", (sheet) => field(sheet, "Name").fill("Savings"));
    await make("/more/categories", "Add a category", (sheet) => field(sheet, "Name").fill("Food"));
    await make("/more/special-dates", "Add a Special Date", async (sheet) => {
      await field(sheet, "Name").fill("Retirement");
      await field(sheet, "Date").fill("2055-03-01");
    });
    await make("/more/yearly-parameters", "Add a year", async (sheet) => {
      await field(sheet, "From").fill("2026-01-01");
      await field(sheet, "Prisbasbelopp").fill("59 200");
    });
    await first.goto("/more/currency");
    await shown(field(first, "1 GBP costs")).toBe("13,3");
    // The economy, its name, four things and three rates are stored on the device before it is closed.
    await expect.poll(async () => (await written(first)).length).toBe(9);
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
    const asked = await rateServer(viewer, { EURSEK: 12 });
    const disabled = async () => {
      const controls = viewer.locator("main").locator("input, select, textarea");
      expect(await controls.count()).toBeGreaterThan(0);
      expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
    };
    for (const [path, list, row, add] of [
      ["/more/account-types", "Account types", "Savings", "Add an account type"],
      ["/more/categories", "Categories", "Food", "Add a category"],
      ["/more/special-dates", "Special Dates", "Retirement", "Add a Special Date"],
      ["/more/yearly-parameters", "Yearly parameters", "From 1 Jan 2026", "Add a year"],
    ] as const) {
      await viewer.goto(path);
      const item = rows(viewer, list).filter({ hasText: row });
      await item.getByRole("button", { name: new RegExp(row) }).click();
      await disabled();
      await expect(item.getByRole("button", { name: "Delete" })).toBeHidden();
      await expect(viewer.getByRole("button", { name: add })).toBeHidden();
    }
    // The rates are there to read. A viewer's device fetches none, as it couldn't store them.
    await viewer.goto("/more/currency");
    await shown(field(viewer, "1 EUR costs")).toBe("11,5");
    await disabled();
    await expect(viewer.getByRole("button", { name: "Fetch the latest rates" })).toBeHidden();
    await viewer.goto("/more/forecast");
    await expect(field(viewer, "Samples")).toBeDisabled();
    await disabled();
    expect(asked).toEqual([]);
  });
}

screens();

test.describe("in a wide window", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  screens();
});
