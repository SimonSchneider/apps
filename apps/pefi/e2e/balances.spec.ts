import { expect, test, type Page } from "@playwright/test";
import { amount, signedAmount } from "../web/src/ui/format.ts";
import { importMade } from "./balances.made.ts";
import { goOffline, places, signIn, synced, unique, written } from "./helpers.ts";

/** Figures are grouped with spaces that don't break, which nobody types in a test. */
const pattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s");
const exactly = (text: string) => new RegExp(`^${pattern(text)}$`);
const has = (text: string) => new RegExp(pattern(text));

const field = (page: Page, account: string) => page.getByLabel(new RegExp(`^${account}, balance on `));
const total = (page: Page) => page.getByRole("complementary", { name: "The day’s total" });
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Balances" }).getByRole("link", { name });
/** What the edits since `from` stored as balances. */
const stored = async (page: Page, from: number) => (await written(page)).slice(from).map((edit) => [edit.type, edit.fields["amount"]]);

const sizes = {
  phone: {},
  wide: { viewport: { width: 1280, height: 860 }, isMobile: false, hasTouch: false },
};

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("a day’s balances are recorded with the keyboard alone, changed, cleared and brought back", async ({ page }) => {
      await importMade(page);
      await places(page).getByRole("link", { name: "Balances" }).click();
      await expect(total(page)).toContainText("Recorded 0 of 3");
      // Each account says what it held last.
      await expect(field(page, "Checking")).toHaveAttribute("placeholder", exactly("12 501"));
      const before = (await written(page)).length;

      // Typing and Enter, account by account, in the order of the types.
      await field(page, "Checking").focus();
      await page.keyboard.type("13 000,50");
      await expect(total(page)).toContainText("Recorded 1 of 3");
      await page.keyboard.press("Enter");
      await expect(field(page, "Savings")).toBeFocused();
      // A field that nothing is typed in writes nothing.
      await page.keyboard.press("Enter");
      await expect(field(page, "Mortgage")).toBeFocused();
      await page.keyboard.type("-1990000+5000");
      await page.keyboard.press("Enter");
      await expect(field(page, "Mortgage")).toHaveValue(exactly("−1 985 000"));
      await expect.poll(() => stored(page, before)).toEqual([["balance", "13000.5"], ["balance", "-1985000"]]);
      await expect(field(page, "Savings")).toHaveValue("");

      // The day's total: what was recorded, and what it did to the Net Worth.
      await expect(total(page)).toContainText("Recorded 2 of 3");
      await expect(total(page)).toContainText(amount(13000.5 - 1985000));
      await expect(total(page)).toContainText(signedAmount(500 + 15000));
      await expect(page.getByRole("region", { name: "Loans" })).toContainText(signedAmount(15000));

      // The balance of the day is there to change.
      await field(page, "Checking").focus();
      await page.keyboard.type("14000");
      await page.keyboard.press("Tab");
      await expect(field(page, "Checking")).toHaveValue(exactly("14 000"));
      await expect.poll(() => stored(page, before)).toHaveLength(3);

      // Emptying the field removes it, and that can be undone.
      await field(page, "Checking").focus();
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Enter");
      await expect(page.getByText(/^Removed the balance of Checking on /)).toBeVisible();
      await expect(total(page)).toContainText("Recorded 1 of 3");
      await expect(field(page, "Checking")).toHaveValue("");
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(field(page, "Checking")).toHaveValue(exactly("14 000"));
      await expect(total(page)).toContainText("Recorded 2 of 3");

      // What isn't an amount is said next to the field, and nothing is stored.
      const edits = (await written(page)).length;
      await field(page, "Savings").focus();
      await page.keyboard.type("a lot");
      await page.keyboard.press("Tab");
      await expect(page.getByRole("region", { name: "Everyday" }).getByRole("alert")).toBeVisible();
      expect((await written(page)).length).toBe(edits);
    });

    test("an uncertain balance counts as its mean and says how wide it is", async ({ page }) => {
      await importMade(page);
      await page.goto("/balances");
      const before = (await written(page)).length;
      await field(page, "Savings").focus();
      await page.keyboard.type("normal(150000; 20000)");
      await page.keyboard.press("Enter");
      await expect(field(page, "Savings")).toHaveValue(exactly("≈ 150 000"));
      await expect.poll(() => stored(page, before)).toEqual([["balance", "normal(150000,20000)"]]);
      const everyday = page.getByRole("region", { name: "Everyday" });
      await expect(everyday).toContainText(`give or take ${amount(20000)}`);
      await expect(everyday).toContainText(`≈ ${signedAmount(50000)}`);
      await expect(total(page)).toContainText(amount(150000));
      // The accounts' list counts it the same way.
      await tab(page, "Accounts").click();
      await expect(page.getByRole("link", { name: /^Savings/ })).toContainText(amount(150000));
    });

    test("the table has the same balances, and every cell is changed in place", async ({ page }) => {
      await importMade(page);
      await page.goto("/balances");
      await field(page, "Checking").focus();
      await page.keyboard.type("14000");
      await page.keyboard.press("Enter");
      await tab(page, "Table").click();
      const table = page.getByRole("table");
      // Dates down, the newest first, and accounts across by type.
      await expect(table.getByRole("row")).toHaveCount(2 + 3);
      await expect(table.getByRole("columnheader", { name: "Checking" })).toBeVisible();
      await expect(table.getByRole("row").nth(2)).toContainText(has("14 000"));
      await expect(table.getByRole("row", { name: /^1 Feb 2026/ })).toContainText(has("12 500,5"));

      // A cell becomes a field when it is entered, and Enter goes down the column.
      await page.getByRole("button", { name: /^Checking, .+: 14\s000/ }).click();
      await page.keyboard.type("15 000");
      await page.keyboard.press("Enter");
      await expect(page.getByLabel("Checking, 1 Feb 2026")).toBeFocused();
      await page.keyboard.type("12000");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: /^Checking, 1 Feb 2026: 12\s000/ })).toBeVisible();
      // Emptying a cell removes its balance.
      await page.getByRole("button", { name: /^Mortgage, 1 Feb 2026: / }).click();
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Tab");
      await expect(page.getByText("Removed the balance of Mortgage on 1 Feb 2026")).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(page.getByRole("button", { name: /^Mortgage, 1 Feb 2026: −2\s000\s000/ })).toBeVisible();

      // A date's balances go at once, and come back.
      await page.getByRole("button", { name: "Remove the balances of 1 Jan 2026" }).click();
      await expect(page.getByText("Removed 3 balances of 1 Jan 2026")).toBeVisible();
      await expect(table.getByRole("row")).toHaveCount(2 + 2);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(table.getByRole("row")).toHaveCount(2 + 3);

      // Moving a date moves its balances, but not onto another one's.
      await page.getByRole("button", { name: "1 Jan 2026, change the date" }).click();
      await page.getByLabel("Date of the balances of 1 Jan 2026").fill("2026-02-01");
      await expect(table.getByRole("alert")).toContainText("already");
      await page.getByLabel("Date of the balances of 1 Jan 2026").fill("2026-01-15");
      await expect(page.getByText("Moved 3 balances to 15 Jan 2026")).toBeVisible();
      await expect(table.getByRole("row", { name: /^15 Jan 2026/ })).toContainText(has("100 000"));

      // The check-in has what the table changed.
      await tab(page, "Check-in").click();
      await expect(field(page, "Checking")).toHaveValue(exactly("15 000"));
    });

    test("a new date gets a row in the table", async ({ page }) => {
      await importMade(page);
      await page.goto("/balances/table");
      const table = page.getByRole("table");
      await expect(table.getByRole("row")).toHaveCount(2 + 2);
      await page.getByRole("button", { name: "New date" }).click();
      await expect(table.getByRole("row")).toHaveCount(2 + 3);
      // It starts in the first account's cell.
      await expect(page.getByRole("textbox", { name: /^Checking, / })).toBeFocused();
      await page.keyboard.type("500");
      await page.keyboard.press("Tab");
      await expect(page.getByRole("button", { name: /^Checking, .+: 500, down$/ })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("table").getByRole("row")).toHaveCount(2 + 3);
    });
  });
}

test("on a phone, the keys that a number pad lacks are in the total’s bar, and above the keyboard in the table", async ({ page }) => {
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
  await importMade(page);
  await page.goto("/balances");
  const signs = page.getByRole("group", { name: "Signs" });
  const before = (await written(page)).length;

  // The check-in: nothing until a field is typed in, then Next in the bar, and with the keyboard up the signs too, all of it right above the keyboard.
  await expect(total(page).getByRole("button", { name: "Next" })).toBeHidden();
  await field(page, "Checking").focus();
  await expect(total(page).getByRole("button", { name: "Next" })).toBeVisible();
  await expect(signs).toBeHidden();
  await keyboard(300);
  await expect(total(page).getByRole("group", { name: "Signs" })).toBeVisible();
  const bar = (await total(page).boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(page.viewportSize()!.height - 300);
  await expect(field(page, "Checking")).toHaveAttribute("inputmode", "decimal");
  await expect(field(page, "Checking")).toHaveAttribute("enterkeyhint", "next");
  await expect(field(page, "Mortgage")).toHaveAttribute("enterkeyhint", "done");
  await page.keyboard.type("13000");
  await signs.getByRole("button", { name: "plus" }).click();
  await page.keyboard.type("500");
  await expect(field(page, "Checking")).toHaveValue("13000+500");
  await expect(total(page)).toContainText("Recorded 1 of 3");
  // Letters stay from field to field, for normal(…) and uniform(…).
  await signs.getByRole("button", { name: "Keyboard with letters" }).click();
  await expect(field(page, "Checking")).toHaveAttribute("inputmode", "text");
  await total(page).getByRole("button", { name: "Next" }).click();
  await expect(field(page, "Savings")).toBeFocused();
  await expect(field(page, "Savings")).toHaveAttribute("inputmode", "text");
  await expect.poll(() => stored(page, before)).toEqual([["balance", "13500"]]);
  await field(page, "Savings").blur();
  await expect(total(page).getByRole("button", { name: "Next" })).toBeHidden();

  // The table has no bar of its own, so a cell has the kit's row of keys above the keyboard, with Next in it.
  await tab(page, "Table").click();
  await page.getByRole("button", { name: /^Checking, .+: 13\s500/ }).click();
  await expect(signs).toBeVisible();
  const row = (await signs.boundingBox())!;
  expect(Math.round(row.y + row.height)).toBe(page.viewportSize()!.height - 300);
  await page.keyboard.type("14000");
  await signs.getByRole("button", { name: "minus" }).click();
  await page.keyboard.type("1");
  await signs.getByRole("button", { name: "Next" }).click();
  // Next goes down the column, as Enter does.
  await expect(page.getByLabel("Checking, 1 Feb 2026")).toBeFocused();
  await expect(page.getByRole("button", { name: /^Checking, .+: 13\s999/ })).toBeVisible();
  await expect.poll(async () => (await stored(page, before)).at(-1)).toEqual(["balance", "13999"]);
});

test("the check-in records the others as last time only when asked, and takes it back", async ({ page }) => {
  await importMade(page);
  await page.goto("/balances");
  // Not before something was recorded.
  await expect(page.getByRole("button", { name: /^Same as last time/ })).toBeHidden();
  await field(page, "Checking").focus();
  await page.keyboard.type("13000");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Same as last time for the other 2" }).click();
  await expect(total(page)).toContainText("Recorded 3 of 3");
  await expect(field(page, "Mortgage")).toHaveValue(exactly("−2 000 000"));
  await expect(total(page)).toContainText(signedAmount(499.5));
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(total(page)).toContainText("Recorded 1 of 3");
});

test("another day is checked in, and an account can be put out of the way", async ({ page }) => {
  await importMade(page);
  await page.goto("/balances?day=2026-02-01");
  // The balances of that day are there to change, and the change is since the day before.
  await expect(field(page, "Checking")).toHaveValue(exactly("12 500,5"));
  await expect(total(page)).toContainText("Recorded 2 of 3");
  await expect(total(page)).toContainText(signedAmount(2500.5 + 10000));
  await page.getByRole("button", { name: "The day before" }).click();
  await expect(page).toHaveURL(/day=2026-01-31$/);
  await expect(field(page, "Checking")).toHaveValue("");
  await expect(field(page, "Checking")).toHaveAttribute("placeholder", exactly("10 000"));

  // An account that is one tap away, and comes back to the check-in.
  await page.getByRole("link", { name: /^Savings/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Savings" })).toBeVisible();
  await page.getByRole("switch", { name: /^In the check-in/ }).uncheck();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(field(page, "Savings")).toBeHidden();
  await expect(total(page)).toContainText("of 2");
  await page.getByRole("button", { name: "1 account out of the way" }).click();
  await expect(field(page, "Savings")).toBeVisible();
});

test("someone who may only look sees every balance and changes none", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  await importMade(anna);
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

  await places(bert).getByRole("link", { name: "Balances" }).click();
  await expect(field(bert, "Checking")).toBeDisabled();
  await expect(field(bert, "Checking")).toHaveAttribute("placeholder", exactly("12 501"));
  await expect(total(bert)).toContainText("Recorded 0 of 3");
  await expect(bert.getByRole("button", { name: /^Same as last time/ })).toBeHidden();

  await tab(bert, "Table").click();
  await expect(bert.getByRole("table").getByRole("row", { name: /^1 Feb 2026/ })).toContainText(has("12 500,5"));
  await expect(bert.getByRole("button", { name: "New date" })).toBeHidden();
  await expect(bert.getByRole("table").getByRole("button")).toHaveCount(0);

  await tab(bert, "Accounts").click();
  await expect(bert.getByRole("region", { name: "Net worth" })).toContainText(amount(12500.5 + 100000 - 2000000));
  await expect(bert.getByRole("link", { name: "Add an account" })).toBeHidden();
  await bert.getByRole("link", { name: /^Checking/ }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Checking" })).toBeVisible();
  await expect(bert.getByLabel("Name", { exact: true })).toBeDisabled();
  await expect(bert.getByLabel("Account type")).toBeDisabled();
  await expect(bert.getByRole("list", { name: "Balances" }).getByRole("listitem")).toHaveCount(2);
  await expect(bert.getByRole("button", { name: "Add a balance" })).toBeHidden();
  await expect(bert.getByRole("button", { name: "Add a growth model" })).toBeHidden();
  await expect(bert.getByRole("button", { name: "Delete the account" })).toBeHidden();

  // What Anna records, Bert sees.
  await anna.goto("/balances");
  await field(anna, "Checking").fill("13000");
  await field(anna, "Checking").press("Enter");
  await bert.goto("/balances");
  await expect(field(bert, "Checking")).toHaveValue(exactly("13 000"));
});

test("balances are recorded offline, and are still there when the app is opened again", async ({ browser }) => {
  const page = await signIn(browser, unique("Anna"));
  await importMade(page);
  await synced(page);
  await goOffline(page);
  await places(page).getByRole("link", { name: "Balances" }).click();
  await field(page, "Checking").fill("13000");
  await field(page, "Checking").press("Enter");
  await field(page, "Savings").fill("uniform(90000; 110000)");
  await field(page, "Savings").press("Enter");
  await expect(total(page)).toContainText("Recorded 2 of 3");
  await synced(page, 2);
  // The app itself opens without the server too.
  await page.reload();
  await expect(field(page, "Checking")).toHaveValue(exactly("13 000"));
  await expect(field(page, "Savings")).toHaveValue(exactly("≈ 100 000"));
  await tab(page, "Table").click();
  await expect(page.getByRole("table").getByRole("row").nth(2)).toContainText(has("13 000"));
  await tab(page, "Accounts").click();
  await expect(page.getByRole("region", { name: "Net worth" })).toContainText(amount(13000 + 100000 - 2000000));
  await page.context().setOffline(false);
  await page.evaluate(() => void dispatchEvent(new Event("online")));
  await synced(page);
});
