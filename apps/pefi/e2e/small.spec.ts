// Phones, down to the smallest, with names as long as people make them: no
// screen is wider than the window, names break between words, and an error is
// where it can be read. Nothing here is anyone's data.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { dayOf } from "../web/src/calc/day.ts";
import { row, type Tables } from "../web/test/made.ts";
import { openMade } from "./balances.made.ts";
import { places, written } from "./helpers.ts";

const TODAY = new Date(2026, 5, 15, 12);
const LONG_ACCOUNT = "Children's education and travel savings account at the old bank";
const LONG_EVENT = "Buy the cabin by the lake and renovate the kitchen";
const LONG_CATEGORY = "Leisure, subscriptions and memberships";

const acc = { checking: "acc-checking-01", pension: "acc-pension-002", children: "acc-children-03", cabin: "acc-cabinloan04" };

/** Accounts with a long name and a balance of nine digits, a transfer in an Event with a long name, and a Bill. */
function longNames(): Tables {
  const first = dayOf("2026-05-01");
  const second = dayOf("2026-06-01");
  return {
    account_type: [row.accountType("type-everyday-1", { name: "Everyday", color: "#2f6fd0" }), row.accountType("type-pension-02", { name: "Pension", color: "#d0a02f" }), row.accountType("type-invest-003", { name: "Investments", color: "#8a4fd0" })],
    transfer_template_category: [row.category("category-housing-0123456789abcde", { name: "Housing" }), row.category("category-leisure-0123456789abcde", { name: LONG_CATEGORY })],
    event: [row.event("event-cabin-0001", dayOf("2028-06-01"), { name: LONG_EVENT })],
    account: [
      row.account(acc.checking, { name: "Checking", type_id: "type-everyday-1" }),
      row.account(acc.pension, { name: "Occupational pension", type_id: "type-pension-02" }),
      row.account(acc.children, { name: LONG_ACCOUNT, type_id: "type-invest-003" }),
      row.account(acc.cabin, { name: "Cabin loan", event_id: "event-cabin-0001" }),
    ],
    account_snapshot: [
      row.snapshot(acc.checking, first, "fixed(16000)"),
      row.snapshot(acc.checking, second, "fixed(17064)"),
      row.snapshot(acc.pension, first, "fixed(123000000)"),
      row.snapshot(acc.pension, second, "fixed(123758819)"),
      row.snapshot(acc.children, first, "fixed(74000)"),
      row.snapshot(acc.children, second, "fixed(74500)"),
    ],
    transfer_template: [
      row.transfer("transfer-cabin-0123456789abcdef0", { name: "Cabin loan payment", from_account_id: acc.checking, to_account_id: acc.cabin, amount_fixed: "fixed(5200)", recurrence: "*-*-28", start_date: 30, event_id: "event-cabin-0001" }),
      row.transfer("transfer-rent-0123456789abcdef01", { name: "Rent", from_account_id: acc.checking, amount_fixed: "fixed(9000)", recurrence: "*-*-27", start_date: dayOf("2025-01-01") }),
      row.transfer("transfer-gym-0123456789abcdef012", { name: "Gym", from_account_id: acc.checking, amount_fixed: "fixed(3022)", recurrence: "*-*-27", start_date: dayOf("2025-01-01"), budget_category_id: "category-leisure-0123456789abcde" }),
    ],
    salary: [row.salary("salary-acme-0123456789abcdef0123", { name: "Acme", to_account_id: acc.checking })],
    salary_amount: [row.salaryAmount("amount-acme-0123456789abcdef0123", "salary-acme-0123456789abcdef0123", { amount: "fixed(41000)", start_date: dayOf("2025-01-01") })],
    bill_account: [row.billAccount("bills-home-0123456789abcdef01234", { name: "Home bills", from_account_id: acc.checking, recurrence: "*-*-28" })],
    bill: [row.bill("bill-power-0123456789abcdef01234", "bills-home-0123456789abcdef01234", { name: "Electricity", budget_category_id: "category-housing-0123456789abcde" })],
    bill_amount: [row.billAmount("billamount-power-0123456789abcde", "bill-power-0123456789abcdef01234", { amount: "fixed(1450)", start_date: dayOf("2025-01-01") })],
    special_date: [row.specialDate("day-retirement", "2030-01-01", { name: "Retirement" })],
    app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "200")],
  };
}

/**
 * The household, open and stored: every row of it is on the device before a
 * screen is opened by its address, which loads the app again.
 */
async function start(page: Page): Promise<void> {
  const tables = longNames();
  await page.clock.setFixedTime(TODAY);
  // Nothing here is in another currency, and no test asks the rate server.
  await page.route("https://api.frankfurter.dev/**", (route) => route.abort());
  await openMade(page, tables);
  // One edit for each row, and one for the economy, which holds the settings.
  const rows = Object.entries(tables).reduce((sum, [name, table]) => sum + (name === "app_setting" ? 0 : table.length), 1);
  await expect.poll(async () => (await written(page)).length).toBe(rows);
}

/** How much wider than the window the page is. */
const tooWide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Whether all of something is inside the window, from side to side. */
async function inWindow(page: Page, what: Locator): Promise<void> {
  const box = (await what.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 0.5);
}

/** How many lines a text takes. */
const lines = (what: Locator) => what.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));

/** The words of a text that are broken inside, each on more than one line. */
const broken = (what: Locator) =>
  what.evaluate((el) => {
    const found: string[] = [];
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size > 1) found.push(word[0]);
      }
    }
    return found;
  });

/** Whether a text is shown whole, and not cut with three dots: at its end, or after its last line. */
const whole = (what: Locator) => what.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1);

/**
 * How many lines a text needs at the least in a box this wide: what it is
 * wide on one line, in parts of that width. It depends on the font, which is
 * wider on some phones than on others.
 */
const linesAt = (what: Locator, wide: number) =>
  what.evaluate((el, wide) => {
    const one = el.cloneNode(true) as HTMLElement;
    one.style.cssText = "position: absolute; width: max-content; white-space: nowrap;";
    el.parentElement!.append(one);
    const needed = Math.ceil(one.getBoundingClientRect().width / wide);
    one.remove();
    return needed;
  }, wide);

/** A place under Balances or Money, by its address: the economy is on the device. */
async function open(page: Page, path: string, title: string | RegExp): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

for (const width of [320, 360, 412]) {
  test.describe(`on a phone ${width} px wide`, () => {
    test.use({ viewport: { width, height: 740 } });

    test("no screen is wider than the window, whatever the names and the amounts are", async ({ page }) => {
      await start(page);

      // The page of an account with a long name: the line above its chart gave way for neither the name nor the amount.
      await open(page, "/balances/accounts", "Balances");
      await page.getByRole("link", { name: new RegExp(`^${LONG_ACCOUNT}`) }).click();
      await expect(page.getByRole("slider")).toBeVisible();
      expect(await tooWide(page)).toBeLessThanOrEqual(0);
      await inWindow(page, places(page).getByRole("link", { name: "More" }));
      // The amount is whole, and the name is what was shortened.
      const value = page.locator(".chart-readout-value");
      await expect(value.locator("strong")).toHaveText(/^74\s500\skr$/);
      await inWindow(page, value.locator("strong"));

      // Nine digits next to a name of twenty letters.
      await open(page, "/balances/accounts", "Balances");
      await page.getByRole("link", { name: /^Occupational pension/ }).click();
      await expect(page.getByRole("slider")).toBeVisible();
      expect(await tooWide(page)).toBeLessThanOrEqual(0);
      await inWindow(page, page.locator(".chart-readout-value strong"));

      // A transfer in an Event with a long name: its mark is as wide as the row at most.
      await open(page, "/money/transfers", "Transfers");
      const mark = page.locator(".transfer-facts > .mark", { hasText: "Buy the cabin" }).first();
      await expect(mark).toBeVisible();
      expect(await tooWide(page)).toBeLessThanOrEqual(0);
      await inWindow(page, mark);
      await inWindow(page, places(page).getByRole("link", { name: "More" }));

      for (const [path, title] of [
        ["/", "Overview"],
        ["/balances", "Balances"],
        ["/balances/table", "Balances"],
        ["/money", "Money"],
        ["/money/bills", "Bills"],
        ["/money/budget", "Budget"],
        ["/money/cashflows", "Cashflows"],
        ["/money/payday?day=2026-06-27", "Payday"],
        ["/future", "Future"],
        ["/more/yearly-parameters", "Yearly parameters"],
        ["/more/forecast", "Forecast settings"],
      ] as const) {
        await open(page, path, title);
        expect(await tooWide(page), path).toBeLessThanOrEqual(0);
        // A title of the app's own is whole next to Back and the account.
        expect(await whole(page.getByRole("heading", { level: 1 })), `the title of ${path}`).toBe(true);
      }
    });

    test("names break between words, and not inside them", async ({ page }) => {
      await start(page);

      // The list of accounts: a name of one word is one line, and one of two words is two at most.
      await open(page, "/balances/accounts", "Balances");
      const name = (text: string) => page.locator(".account-name", { hasText: text });
      expect(await lines(name("Checking"))).toBe(1);
      expect(await lines(name("Occupational pension"))).toBeLessThanOrEqual(2);
      expect(await tooWide(page)).toBeLessThanOrEqual(0);

      // The check-in, which Payday has too: the name doesn't run under its field.
      for (const path of ["/balances", "/money/payday?day=2026-06-27"]) {
        await page.goto(path);
        const row = page.locator(".checkin-row", { hasText: "Occupational pension" });
        await expect(row).toBeVisible();
        expect(await lines(row.locator(".checkin-name"))).toBeLessThanOrEqual(2);
        const [who, field] = [(await row.locator(".checkin-name").boundingBox())!, (await row.getByRole("textbox").boundingBox())!];
        const beside = who.y < field.y + field.height && field.y < who.y + who.height;
        if (beside) expect(who.x + who.width).toBeLessThanOrEqual(field.x);
        // The nine digits that were recorded last are whole in the field.
        expect(await whole(row.getByRole("textbox"))).toBe(true);
      }

      // A category's name in the Budget breaks between its words, and its share and its sum are whole inside the card.
      await open(page, "/money/budget", "Budget");
      const category = page.getByRole("region", { name: LONG_CATEGORY });
      expect(await broken(category.locator("h2 > span:not([class])"))).toEqual([]);
      for (const part of [category.locator("h2 small"), category.locator("h2 .amount")]) {
        expect(await whole(part)).toBe(true);
        const [figure, head] = [(await part.boundingBox())!, (await category.locator("h2").boundingBox())!];
        expect(figure.x + figure.width).toBeLessThanOrEqual(head.x + head.width + 0.5);
      }
      expect(await tooWide(page)).toBeLessThanOrEqual(0);

      // The list of accounts breaks no word either.
      await open(page, "/balances/accounts", "Balances");
      for (const each of await page.locator(".account-name").all()) expect(await broken(each)).toEqual([]);

      // A Bill's name is one line beside or above what it costs.
      await open(page, "/money/bills", "Bills");
      expect(await lines(page.locator(".bill-name", { hasText: "Electricity" }))).toBe(1);
    });

    test("a wrong amount in the check-in says so across the row, in a few lines", async ({ page }) => {
      await start(page);
      for (const path of ["/balances", "/money/payday?day=2026-06-27"]) {
        await page.goto(path);
        const row = page.locator(".checkin-row", { hasText: "Checking" });
        const field = row.getByRole("textbox");
        await field.fill("abc");
        await field.blur();
        const error = row.getByRole("alert");
        await expect(error).toHaveText("That isn’t an amount. Type a number such as 1 234,50, or a sum such as 500+23*1,23.");
        // As wide as the row, where it was as wide as the field and took six lines:
        // so it takes the lines that the row's width asks for, and one more at most, for the words that don't fill a line.
        const [said, whole] = [(await error.boundingBox())!, (await row.boundingBox())!];
        expect(said.width).toBeGreaterThan(whole.width - 2);
        expect(await lines(error)).toBeLessThanOrEqual((await linesAt(error, whole.width)) + 1);
        expect(await lines(error)).toBeLessThanOrEqual(4);
        // The number in the example stays in one piece.
        expect(await error.textContent()).toContain("1\u00a0234,50");
      }
    });

    test("a wrong amount in the table says so under its field, and in sight with it", async ({ page }) => {
      await start(page);
      await open(page, "/balances/table", "Balances");
      const table = page.locator(".table-wrap");
      // The last account's column, which the table scrolls to.
      const cell = table.getByRole("button", { name: /^Occupational pension, 1 Jun 2026/ });
      await cell.scrollIntoViewIfNeeded();
      await cell.click();
      const field = table.getByRole("textbox", { name: /^Occupational pension, 1 Jun 2026/ });
      await field.fill("abc");
      // Enter is the keyboard's Next, which goes on to the balance of the date below.
      await field.press("Enter");
      const error = table.getByRole("alert");
      await expect(error).toContainText("That isn’t an amount.");
      const [said, typed, dates, frame] = [(await error.boundingBox())!, (await field.boundingBox())!, (await table.locator("tbody th").first().boundingBox())!, (await table.boundingBox())!];
      // No wider than its field, so that its column stays as it was, and right of the dates, which stay in place.
      expect(said.width).toBeLessThanOrEqual(typed.width + 1);
      expect(said.x).toBeGreaterThanOrEqual(dates.x + dates.width - 1);
      expect(said.x + said.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
      expect(said.y + said.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
    });

    test("what is tapped is as large as a finger: the × of a date, an account's name above the table, a link in a sentence and a name in the diagram", async ({ page }) => {
      await start(page);
      await open(page, "/balances/table", "Balances");
      const table = page.locator(".table-wrap");
      // Deleting a date's balances is no smaller than anything else, and a gap away from changing the date.
      const [date, remove] = [(await table.getByRole("button", { name: "1 Jun 2026, change the date" }).boundingBox())!, (await table.getByRole("button", { name: "Delete the balances of 1 Jun 2026" }).boundingBox())!];
      expect(remove.width).toBeGreaterThanOrEqual(44);
      expect(remove.height).toBeGreaterThanOrEqual(44);
      expect(remove.x - (date.x + date.width)).toBeGreaterThanOrEqual(8);
      // An account's name leads to it from the whole of its cell.
      const name = (await table.getByRole("link", { name: "Checking" }).boundingBox())!;
      expect(name.height).toBeGreaterThanOrEqual(44);
      expect(name.width).toBeGreaterThanOrEqual(100);

      // A link in a sentence is taller than its words, and the sentence is no taller for it.
      await open(page, "/", "Overview");
      const link = page.getByRole("main").getByRole("link", { name: "Accounts", exact: true });
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await lines(page.getByRole("main").locator("p", { has: page.getByRole("link", { name: "Accounts", exact: true }) }))).toBeLessThanOrEqual(3);

      // A name in the diagram is tapped above and below its two lines too, where no other name is.
      await open(page, "/money/cashflows", "Cashflows");
      const node = page.locator(".chart-flow-node").first();
      await expect(node).toBeVisible();
      const reached = await page.locator(".chart-flow-node").evaluateAll((nodes) =>
        nodes.map((each) => {
          const [box, reach] = [each.getBoundingClientRect(), parseFloat((each as HTMLElement).style.getPropertyValue("--reach"))];
          const at = (y: number) => document.elementFromPoint(box.left + box.width / 2, y)?.closest("button") === each;
          return { reach, above: at(box.top - reach + 1), below: at(box.bottom + reach - 1), tall: box.height + 2 * reach };
        }),
      );
      expect(reached.length).toBeGreaterThan(1);
      for (const each of reached) expect(each.reach === 0 || (each.above && each.below), JSON.stringify(each)).toBe(true);
      expect(Math.max(...reached.map((each) => each.tall))).toBeGreaterThanOrEqual(44);
    });

    test("the Overview's buttons are inside their card, and the chart's legend has its names whole", async ({ page }) => {
      await start(page);
      await open(page, "/", "Overview");
      const card = (await page.locator(".card", { has: page.getByRole("link", { name: "Payday" }) }).boundingBox())!;
      for (const name of ["Record balances", "Payday"]) {
        const button = (await page.getByRole("main").getByRole("link", { name, exact: true }).boundingBox())!;
        expect(button.x).toBeGreaterThanOrEqual(card.x);
        expect(button.x + button.width).toBeLessThanOrEqual(card.x + card.width);
      }
      const legend = page.locator(".chart-legend");
      await expect(legend.locator(".chart-legend-name")).toHaveText(["Everyday", "Investments", "Pension", "Uncategorized"]);
      for (const name of await legend.locator(".chart-legend-name").all()) expect(await whole(name), await name.textContent() ?? "").toBe(true);
      // The names beside the ring are whole too.
      const ring = page.getByRole("region", { name: "By account type" });
      for (const name of await ring.locator(".chart-ring-name").all()) expect(await whole(name), await name.textContent() ?? "").toBe(true);
    });
  });
}
