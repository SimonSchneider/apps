import { expect, test, type Page } from "@playwright/test";
import { amount } from "../web/src/ui/format.ts";
import { row, type Tables } from "../web/test/made.ts";
import { openMade } from "./balances.made.ts";
import { openFile, signIn, sizes, synced, unique, written } from "./helpers.ts";
import { reference } from "./reference.ts";

/** Figures are grouped with spaces that don't break, which nobody types in a test. */
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s");
const has = (text: string) => new RegExp(escaped(text));
/** These texts in this order, with anything between them. */
const inOrder = (...texts: string[]) => new RegExp(texts.map(escaped).join(".*"));

/** Stands in for the rate server: made-up rates by the two currencies, such as EURSEK, whether it can be reached, and what it was asked. */
interface RateServer {
  rates: Record<string, number>;
  down: boolean;
  asked: string[];
}

async function rateServer(page: Page, rates: Record<string, number> = {}, down = false): Promise<RateServer> {
  const server: RateServer = { rates, down, asked: [] };
  await page.route("https://api.frankfurter.dev/**", (route) => {
    const url = new URL(route.request().url());
    const [base, to] = [url.searchParams.get("base")!, url.searchParams.get("symbols")!];
    server.asked.push(base + to);
    if (server.down) return route.abort();
    const rate = server.rates[base + to];
    const headers = { "access-control-allow-origin": "*" };
    if (rate === undefined) return route.fulfill({ status: 404, contentType: "application/json", headers, body: '{"message":"not found"}' });
    return route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ amount: 1, base, date: "2026-06-12", rates: { [to]: rate } }) });
  });
  return server;
}

interface Case {
  name: string;
  today: string;
  export: { tables: Record<string, Record<string, unknown>[]> };
  given: { rates: { from: string; to: string; rate?: number }[] };
  expect: { bills: { id: string; name: string; bills: { id: string; name: string; monthly: number; yearly: number; current_period: string }[] }[] };
}

const accounts = (page: Page) => page.getByRole("list", { name: "Bill accounts" }).locator("> li");
const billsOf = (page: Page, account: string) => page.getByRole("list", { name: `Bills of ${account}` }).getByRole("listitem");
const sum = (page: Page) => page.getByRole("region", { name: "Every bill" });
const today = (page: Page) => page.getByRole("region", { name: "Today" });
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const notice = (page: Page) => page.locator(".rate-notice");

/** A household to add bills to: an account to pay from and a budget category. */
function home(): Tables {
  return {
    account: [row.account("acc-checking-01", { name: "Checking" })],
    transfer_template_category: [row.category("category-housing-0123456789abcde", { name: "Housing" })],
  };
}

const HOME = "bills-home-0123456789abcdef01234";
const INSURANCE = "bill-insurance-0123456789abcdef0";

/** The same with a Bill account that pays the rent, and an insurance of 1 200 EUR a year. */
function withBills(): Tables {
  return {
    ...home(),
    bill_account: [row.billAccount(HOME, { name: "Home", from_account_id: "acc-checking-01" })],
    bill: [row.bill("bill-rent-0123456789abcdef012345", HOME, { name: "Rent", budget_category_id: "category-housing-0123456789abcde" }), row.bill(INSURANCE, HOME, { name: "Insurance", url: "https://www.forsakring.example.se/mina-sidor" })],
    bill_amount: [row.billAmount("billamount-rent-0123456789abcdef", "bill-rent-0123456789abcdef012345", { amount: "fixed(9000)" }), row.billAmount("billamount-insurance-0123456789a", INSURANCE, { amount: "fixed(1200)", period: "yearly", currency: "EUR" })],
  };
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("the bills of a reference case cost what pefigo said", async ({ page }) => {
      // Two Bill accounts, one of them switched off, with eight Bills, some in other currencies.
      const c = reference<Case>("generated/75");
      await page.clock.install({ time: new Date(`${c.today}T12:00:00`) });
      // The household has no rates: the first visit fetches them, here the ones pefigo counted with.
      const server = await rateServer(page, Object.fromEntries(c.given.rates.filter((r) => r.rate !== undefined).map((r) => [r.from + r.to, r.rate!])));
      await page.goto("/");
      await openFile(page, c.export);

      await page.goto("/money/bills");
      await expect(page.getByRole("heading", { level: 1, name: "Bills" })).toBeVisible();
      expect(c.expect.bills.map((a) => a.name)).toEqual(["Abonnemang", "Räkningar"]);
      await expect(accounts(page)).toHaveText(c.expect.bills.map((a) => new RegExp(`^${a.name}`)));
      await expect(notice(page)).toBeHidden();
      expect(server.asked.length).toBeGreaterThan(0);
      for (const account of c.expect.bills) {
        const lines = billsOf(page, account.name);
        await expect(lines).toHaveText(account.bills.map((b) => new RegExp(`^${b.name}`)));
        for (const [i, bill] of account.bills.entries()) {
          await expect(lines.nth(i)).toContainText(has(`${amount(bill.monthly)} a month`));
          await expect(lines.nth(i)).toContainText(has(`${amount(bill.yearly)} a year`));
        }
      }
      // What they come to: the Bills that are switched on, of the Bill account that is.
      const off = new Set(c.export.tables["bill"]!.filter((b) => !b["enabled"]).map((b) => b["id"]));
      const counted = c.expect.bills[1]!.bills.filter((b) => !off.has(b.id));
      const monthly = counted.reduce((total, b) => total + b.monthly, 0);
      await expect(sum(page)).toContainText(has(amount(monthly)));
      await expect(sum(page)).toContainText(has(`${amount(counted.reduce((total, b) => total + b.yearly, 0))} a year`));
      await expect(accounts(page).nth(0)).toContainText("Disabled");
      await expect(accounts(page).nth(1)).toContainText("Every 3rd month on the 15th");
      await expect(accounts(page).nth(1)).toContainText(has(amount(monthly)));

      // A Bill's page has the same, and its amounts.
      const gym = c.expect.bills[1]!.bills[0]!;
      expect(gym.name).toBe("Gym");
      await billsOf(page, "Räkningar").first().getByRole("link").click();
      await expect(page.getByRole("heading", { level: 1, name: "Gym" })).toBeVisible();
      await expect(today(page)).toContainText(has(amount(gym.monthly)));
      await expect(today(page)).toContainText(has(`${amount(gym.yearly)} a year`));
      await expect(part(page, "Amounts").getByRole("listitem")).toHaveCount(c.export.tables["bill_amount"]!.filter((a) => a["bill_id"] === gym.id).length);
      // Back leads to the list it was opened from. Its Bill account's page has its Bills too.
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Bills" })).toBeVisible();
      await accounts(page).nth(1).getByRole("link", { name: /^Räkningar/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Räkningar" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Its bills" }).getByRole("listitem")).toHaveText(c.expect.bills[1]!.bills.map((b) => new RegExp(`^${b.name}`)));
      await expect(page.getByRole("region", { name: "This month" })).toContainText(has(amount(monthly)));
    });

    test("a bill by the year in EUR is made, counted by a typed rate and by a fetched one, deleted and brought back", async ({ page }) => {
      await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
      // The rate server can't be reached.
      const server = await rateServer(page, { EURSEK: 11.47 }, true);
      await openMade(page, home());
      await page.goto("/money/bills");
      await expect(page.getByText("There are no bills yet.")).toBeVisible();

      await page.getByRole("link", { name: "Add a bill account" }).first().click();
      const sheet = page.getByRole("dialog", { name: "New bill account" });
      await expect(sheet.getByRole("button", { name: "Add the bill account" })).toBeDisabled();
      await sheet.getByLabel("Name", { exact: true }).fill("Home");
      await sheet.getByLabel("Pays from", { exact: true }).selectOption({ label: "Checking" });
      await sheet.getByRole("button", { name: "Add the bill account" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
      await expect(page.getByLabel("Pays", { exact: true })).toHaveValue("monthly");
      await expect(page.getByLabel("Pays: day", { exact: true })).toHaveValue("1");
      await expect(page.getByText("No bills yet.")).toBeVisible();

      // A Bill by the year, in EUR.
      await page.getByRole("button", { name: "Add a bill" }).click();
      const bill = page.getByRole("dialog", { name: "New bill" });
      await expect(bill.getByRole("button", { name: "Add the bill" })).toBeDisabled();
      await bill.getByLabel("Name", { exact: true }).fill("Insurance");
      await expect(bill.getByLabel("Bill account", { exact: true })).toHaveValue(/.+/);
      await bill.getByLabel("Charged", { exact: true }).selectOption("yearly");
      await bill.getByLabel("Currency", { exact: true }).selectOption("EUR");
      await bill.getByLabel("Amount a year", { exact: true }).fill("1200");
      await bill.getByLabel("Budget category", { exact: true }).selectOption({ label: "Housing" });
      await bill.getByRole("button", { name: "Add the bill" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Insurance" })).toBeVisible();
      await expect(part(page, "Amounts").getByRole("listitem")).toHaveText([inOrder("From 15 Jun 2026", "1 200 € a year")]);

      // There is no rate for EUR, and it couldn't be fetched: the screen says which one, and where to type it.
      await expect(notice(page)).toContainText("There is no exchange rate from EUR to SEK, so bills in it can’t be counted.");
      await expect(notice(page)).toContainText("It couldn’t be fetched.");
      expect(server.asked).toContain("EURSEK");
      await expect(today(page)).toContainText("It can’t be counted without the exchange rate.");
      await notice(page).getByRole("link", { name: "Type it under Currency" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Currency" })).toBeVisible();
      await page.getByLabel("1 EUR costs", { exact: true }).fill("11,5");
      await page.getByLabel("1 EUR costs", { exact: true }).blur();
      await page.goto("/money/bills");
      // 1 200 × 11,5 = 13 800 a year, which is 1 150 a month.
      await expect(notice(page)).toBeHidden();
      await expect(sum(page)).toContainText(has(amount(1150)));
      await expect(billsOf(page, "Home")).toHaveText([inOrder(`Insurance`, `Housing · By the year`, `${amount(1150)} a month`, `${amount(13800)} a year`)]);

      // Without the rate again, the list still has its names, and fetches the rate when it is asked to.
      await page.goto("/more/currency");
      await page.getByLabel("1 EUR costs", { exact: true }).fill("");
      await page.getByLabel("1 EUR costs", { exact: true }).blur();
      await page.goto("/money/bills");
      await expect(notice(page)).toContainText("There is no exchange rate from EUR to SEK");
      await expect(billsOf(page, "Home")).toHaveText([/^Insurance/]);
      await expect(sum(page)).toContainText("It can’t be counted without the exchange rate.");
      // It tried by itself when the list opened, while the server was still down.
      await expect(notice(page)).toContainText("It couldn’t be fetched.");
      server.down = false;
      await notice(page).getByRole("button", { name: "Fetch the rate" }).click();
      await expect(notice(page)).toBeHidden();
      // 1 200 × 11,47 = 13 764.
      await expect(sum(page)).toContainText(has(amount(1147)));
      await expect(billsOf(page, "Home").first()).toContainText(has(`${amount(13764)} a year`));

      // A second Bill, by the month, from the list.
      await accounts(page).first().getByRole("link", { name: "Add a bill" }).click();
      await bill.getByLabel("Name", { exact: true }).fill("Rent");
      await bill.getByLabel("Amount a month", { exact: true }).fill("9000");
      await bill.getByRole("button", { name: "Add the bill" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
      await expect(today(page)).toContainText(has(amount(9000)));
      await expect(today(page)).toContainText("Home pays it every month on the 1st.");

      // pefigo's checks: an amount's end is after its start, and a bill needs a name. What isn't saved stays as typed, with the reason next to it.
      const amounts = part(page, "Amounts");
      await amounts.getByRole("listitem").getByRole("button").first().click();
      const edits = (await written(page)).length;
      await amounts.getByLabel("Until", { exact: true }).fill("2026-01-01");
      await amounts.getByLabel("Until", { exact: true }).blur();
      await expect(amounts.getByRole("alert")).toContainText("The end has to be after the start");
      await page.getByLabel("Name", { exact: true }).fill("");
      await page.getByLabel("Name", { exact: true }).blur();
      await expect(page.getByRole("alert").filter({ hasText: "This can’t be empty." })).toBeVisible();
      expect((await written(page)).length).toBe(edits);
      await page.getByLabel("Name", { exact: true }).fill("Rent");
      await page.getByLabel("Name", { exact: true }).blur();
      await amounts.getByLabel("Until", { exact: true }).fill("2027-01-01");
      await amounts.getByLabel("Until", { exact: true }).blur();
      await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "billAmount", fields: { end: "2027-01-01" } });
      await expect(amounts.getByRole("listitem")).toContainText(has("15 Jun 2026 to 1 Jan 2027"));

      // Its link, and an End that has passed: nothing is charged.
      await page.getByLabel("Link", { exact: true }).fill("www.hyresvarden.example.se/avi");
      await page.getByLabel("Link", { exact: true }).blur();
      await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "bill", fields: { url: "https://www.hyresvarden.example.se/avi" } });
      await page.getByRole("button", { name: "Add an End" }).click();
      const end = page.getByRole("dialog", { name: "New End" });
      await end.getByLabel("End Date", { exact: true }).fill("2026-06-01");
      await end.getByRole("button", { name: "Add the End" }).click();
      await expect(today(page)).toContainText("Ended.");
      await expect(today(page)).toContainText(has(amount(0)));
      const ends = part(page, "Ends");
      // What was just added is open.
      await ends.getByRole("button", { name: "Delete this End" }).click();
      await expect(today(page)).toContainText(has(amount(9000)));

      // Back at the list, and on to its Bill account: both Bills, the most a month first.
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Bills" })).toBeVisible();
      await accounts(page).first().getByRole("link", { name: /^Home/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
      const own = page.getByRole("list", { name: "Its bills" }).getByRole("listitem");
      await expect(own).toHaveText([inOrder(`Rent`, `Example`, `${amount(9000)} a month`), /^Insurance/]);
      await expect(page.getByRole("region", { name: "This month" })).toContainText(has(amount(10147)));

      // Deleting the Bill account takes its Bills and their amounts along, and one Undo brings all of it back.
      await page.getByRole("button", { name: "Delete the bill account" }).click();
      await expect(page.getByText("There are no bills yet.")).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(billsOf(page, "Home")).toHaveText([/^Rent/, /^Insurance/]);
      await expect(sum(page)).toContainText(has(amount(10147)));
      await expect(accounts(page).first()).toContainText("from Checking · Every month on the 1st");

      // A Bill is deleted and brought back, with its amount. Deleting it leads back to where it was opened from.
      await billsOf(page, "Home").nth(1).getByRole("link").click();
      await page.getByRole("button", { name: "Delete the bill" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Bills" })).toBeVisible();
      await expect(billsOf(page, "Home")).toHaveText([/^Rent/]);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(billsOf(page, "Home")).toHaveText([/^Rent/, inOrder(`Insurance`, `${amount(1147)} a month`)]);

      // Switched off, a Bill is no longer counted. Another Bill account takes it over.
      await billsOf(page, "Home").nth(1).getByRole("link").click();
      await page.getByLabel("Enabled", { exact: true }).uncheck();
      await page.goto("/money/bills");
      await expect(sum(page)).toContainText(has(amount(9000)));
      await expect(sum(page)).toContainText("1 bill isn’t counted");
      await expect(billsOf(page, "Home").nth(1)).toContainText("Disabled");
      // What it shows is what it would cost, and says so.
      await expect(billsOf(page, "Home").nth(1).locator(".bill-costs")).toContainText(/a year\s*if switched on$/);
      await expect(billsOf(page, "Home").nth(0).locator(".bill-costs")).not.toContainText("if switched on");
      await page.getByRole("link", { name: "Add a bill account" }).click();
      await sheet.getByLabel("Name", { exact: true }).fill("Subscriptions");
      await sheet.getByRole("button", { name: "Add the bill account" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Subscriptions" })).toBeVisible();
      await page.goto("/money/bills");
      await billsOf(page, "Home").nth(1).getByRole("link").click();
      await page.getByLabel("Bill account", { exact: true }).selectOption({ label: "Subscriptions" });
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Bills" })).toBeVisible();
      await expect(billsOf(page, "Subscriptions")).toHaveText([/^Insurance/]);
      // Opened by its address, a Bill's Back leads to its Bill account.
      await billsOf(page, "Subscriptions").first().getByRole("link").click();
      await expect(page.getByRole("heading", { level: 1, name: "Insurance" })).toBeVisible();
      const address = new URL(page.url()).pathname;
      await page.goto("/more");
      await page.goto(address);
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Subscriptions" })).toBeVisible();
      await expect(own).toHaveText([/^Insurance/]);
    });
  });
}

test("a new bill that has several bill accounts to choose from asks for one, and says nothing is wrong before one is chosen", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await rateServer(page, { EURSEK: 11.5 });
  const made = withBills();
  await openMade(page, { ...made, bill_account: [...made.bill_account!, row.billAccount("bills-cabin-0123456789abcdef0123", { name: "Cabin", from_account_id: null })], event: [row.event("event-move-00001", 20878, { name: "Move" })] });
  await page.goto("/future");
  await page.getByRole("link", { name: /^Move/ }).click();
  // As an Event's page leads to it: the Event is filled in, and the bill account isn't.
  await page.getByRole("region", { name: "What it adds" }).getByRole("link", { name: "A bill", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "New bill" });
  const account = sheet.getByLabel("Bill account", { exact: true });
  await expect(account.locator("option:checked")).toHaveText("Choose…");
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await expect(account).not.toHaveAttribute("aria-invalid", "true");
  await sheet.getByLabel("Name", { exact: true }).fill("Storage");
  // It still can't be added without one.
  await expect(sheet.getByRole("button", { name: "Add the bill" })).toBeDisabled();
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await account.selectOption({ label: "Cabin" });
  await sheet.getByRole("button", { name: "Add the bill" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Storage" })).toBeVisible();
  await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "bill", fields: { name: "Storage" } });
});

test("a bill made for an Event is in it, and so is its amount", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await rateServer(page, { EURSEK: 11.5 });
  await openMade(page, { ...withBills(), event: [row.event("event-move-00001", 20878, { name: "Move" })] });
  await page.goto("/money/bills");
  await billsOf(page, "Home").first().getByRole("link").click();
  const event = (await page.getByLabel("Event", { exact: true }).locator("option", { hasText: "Move" }).getAttribute("value"))!;
  // Where an Event's own page leads to add a bill to it.
  await page.goto(`/money/bills/item/new?event=${event}`);
  const sheet = page.getByRole("dialog", { name: "New bill" });
  await expect(sheet.getByLabel("Event", { exact: true })).toHaveValue(event);
  await sheet.getByLabel("Name", { exact: true }).fill("Storage");
  await sheet.getByLabel("Amount a month", { exact: true }).fill("800");
  await expect(sheet).toContainText("From the Event’s date.");
  await sheet.getByRole("button", { name: "Add the bill" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Storage" })).toBeVisible();
  await expect(page.getByLabel("Event", { exact: true })).toHaveValue(event);
  await expect(part(page, "Amounts").getByRole("listitem")).toHaveText([inOrder("From 1 Mar 2027", `${amount(800)} a month`)]);
  await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "billAmount", fields: { event, startOffset: 0, period: "monthly" } });
  // The Event is in 2027: nothing is charged yet.
  await expect(today(page)).toContainText("Not started.");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("list", { name: "Its bills" }).getByRole("listitem").last()).toHaveText(inOrder("Storage", "Not started", "Move"));
});

test("a bill account that doesn't pay once a month warns about its bills by the year, and no number changes", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await rateServer(page);
  const BOAT = "bill-boat-0123456789abcdef012345";
  // The bill account pays on the 10th of every third month. The boat costs 3 600 a year, and the chimney sweep 300 each time.
  await openMade(page, {
    ...home(),
    bill_account: [row.billAccount(HOME, { name: "Quarterly", from_account_id: "acc-checking-01", recurrence: "*-*/3-10" })],
    bill: [row.bill(BOAT, HOME, { name: "Boat" }), row.bill("bill-chimney-0123456789abcdef012", HOME, { name: "Chimney" })],
    bill_amount: [row.billAmount("billamount-boat-0123456789abcdef", BOAT, { amount: "fixed(3600)", period: "yearly" }), row.billAmount("billamount-chimney-0123456789abc", "bill-chimney-0123456789abcdef012", { amount: "fixed(300)" })],
  });
  await page.goto("/money/bills");
  const warning = page.getByRole("note");
  const said = "This one pays every 3rd month on the 10th, 4 times in twelve months, so Boat is charged 4 twelfths of its yearly amount in them.";
  await expect(accounts(page).first().getByRole("note")).toContainText("A bill by the year is charged a twelfth of its yearly amount every time its bill account pays");
  await expect(accounts(page).first().getByRole("note")).toContainText(said);
  // What is counted is as it was: a twelfth of 3 600 a month, and 300.
  await expect(billsOf(page, "Quarterly")).toHaveText([inOrder("Boat", "By the year", `${amount(300)} a month`, `${amount(3600)} a year`), inOrder("Chimney", `${amount(300)} a month`, `${amount(3600)} a year`)]);
  await expect(sum(page)).toContainText(has(amount(600)));

  // The bill by the year says so on its own page, and the one by the month doesn't.
  await billsOf(page, "Quarterly").first().getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Boat" })).toBeVisible();
  await expect(warning).toContainText(said);
  await page.getByRole("link", { name: "Back" }).click();
  // And so does the bill account's own page.
  await accounts(page).first().getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Quarterly" })).toBeVisible();
  await expect(warning).toContainText(said);
  await page.getByRole("list", { name: "Its bills" }).getByRole("listitem").last().getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Chimney" })).toBeVisible();
  await expect(warning).toHaveCount(0);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quarterly" })).toBeVisible();

  // Paid once a month, there is nothing to warn about.
  await page.getByLabel("Pays", { exact: true }).selectOption("monthly");
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole("region", { name: "This month" })).toContainText(has(amount(600)));
});

test("someone who may only look sees every bill and changes none, nor fetches a rate", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  const annas = await rateServer(anna, { EURSEK: 11.5 }, true);
  await openMade(anna, withBills());
  await synced(anna);
  await anna.goto("/more/sharing");
  await anna.getByLabel("Name of the economy", { exact: true }).fill("Home");
  await anna.getByLabel("Name of the economy", { exact: true }).blur();
  await anna.getByLabel("Access for the invited", { exact: true }).selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link", { exact: true }).inputValue();
  const bert = await signIn(browser, unique("Bert"), new URL(link).pathname);
  const berts = await rateServer(bert, { EURSEK: 12 });
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  // The import brought no rate. Someone who may only look is told, and can't fetch it.
  await bert.goto("/money/bills");
  await expect(notice(bert)).toContainText("There is no exchange rate from EUR to SEK");
  await expect(notice(bert)).toContainText("Someone who can change this economy can fetch it, or type it.");
  await expect(notice(bert).getByRole("button")).toBeHidden();
  await expect(billsOf(bert, "Home")).toHaveText([/^Insurance/, /^Rent/]);
  expect(berts.asked).toEqual([]);

  // The owner opens the bills, and the rate is fetched for everyone.
  annas.down = false;
  await anna.goto("/money/bills");
  await expect(sum(anna)).toContainText(has(amount(10150)));
  await synced(anna);
  await expect(notice(bert)).toBeHidden();
  await expect(sum(bert)).toContainText(has(amount(10150)));
  await expect(billsOf(bert, "Home")).toHaveText([inOrder(`Rent`, `${amount(9000)} a month`), inOrder(`Insurance`, `Example`, `${amount(1150)} a month`)]);
  expect(berts.asked).toEqual([]);

  await expect(bert.getByRole("link", { name: "Add a bill account" })).toBeHidden();
  await expect(bert.getByRole("link", { name: "Add a bill" })).toBeHidden();
  const disabled = async () => {
    const controls = bert.locator("main").locator("input, select, textarea");
    expect(await controls.count()).toBeGreaterThan(3);
    expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
  };
  await accounts(bert).first().getByRole("link", { name: /^Home/ }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await disabled();
  for (const name of ["Add a bill", "Delete the bill account"]) await expect(bert.getByRole("button", { name })).toBeHidden();
  await bert.getByRole("list", { name: "Its bills" }).getByRole("link", { name: /^Insurance/ }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Insurance" })).toBeVisible();
  await expect(today(bert)).toContainText(has(amount(1150)));
  await part(bert, "Amounts").getByRole("listitem").getByRole("button").first().click();
  await disabled();
  for (const name of ["Add an amount", "Add an End", "Delete this amount", "Delete the bill"]) await expect(bert.getByRole("button", { name })).toBeHidden();
  // The link can still be followed.
  await expect(bert.getByRole("link", { name: "Link: open" })).toHaveAttribute("href", "https://www.forsakring.example.se/mina-sidor");
});

test("a bill shows the icon of its website, which the device keeps, and its first letter without one", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  await rateServer(anna, { EURSEK: 11.5 });
  const asked: string[] = [];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="teal"/></svg>`;
  await anna.route("**/api/icons/*", (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { icon: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` } });
  });
  await openMade(anna, withBills());
  await anna.goto("/money/bills");
  const icon = (name: string) => billsOf(anna, "Home").filter({ hasText: name }).locator(".bill-icon");
  const drawn = () => icon("Insurance").locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
  await expect.poll(drawn).toBe(true);
  await expect(icon("Rent").locator("img")).toHaveCount(0);
  await expect(icon("Rent")).toHaveAttribute("data-letter", "R");
  // Only the website's name, and nothing more of the link.
  expect(asked).toEqual(["/api/icons/www.forsakring.example.se"]);

  // The device has it from now on.
  await anna.reload();
  await expect.poll(drawn).toBe(true);
  expect(asked).toHaveLength(1);
});
