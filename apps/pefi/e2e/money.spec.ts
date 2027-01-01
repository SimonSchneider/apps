// Money's own page, the Budget, Payday and the Cashflows, held against what
// pefigo answered for a reference case, phone-sized and wide.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { amount, signedAmount } from "../web/src/ui/format.ts";
import { dayOf } from "../web/src/calc/day.ts";
import { row } from "../web/test/made.ts";
import { tables } from "../web/test/money-made.ts";
import { openMade } from "./balances.made.ts";
import { lastWritten, places, sizes, written } from "./helpers.ts";
import { TIMES_78, budgetOf } from "./budgeted.ts";
import { type Case, accountName, exactly, has, openCase, reference } from "./reference.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 13 accounts, 23 rows of transfers, 2 Salaries, 3 Bill accounts with Bills in four currencies, 4 categories. */
const CASE = "generated/78";

const money = async (page: Page) => {
  await places(page).getByRole("link", { name: "Money" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Money" })).toBeVisible();
};
const ways = (page: Page) => page.getByRole("navigation", { name: "Money" });
const back = (page: Page) => page.getByRole("link", { name: "Back", exact: true });

/** The moves pefigo answered, as Payday lists them: from, to and the amount, which pefi rounds to a whole number. */
const movesOf = (c: Case, calculator: any): RegExp[] => calculator.transfers.map((t: any) => has(`${accountName(c, t.from_account_id)} → to ${accountName(c, t.to_account_id)}${amount(t.amount)}`));

async function typeAmount(input: Locator, text: string): Promise<void> {
  await input.fill(text);
  await input.blur();
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("Money has a month's sums and leads to Payday, the transfers, the budget and the cashflows", async ({ page }) => {
      const c = reference(CASE);
      const schedule = c.expect["schedule"];
      await openCase(page, c);
      await money(page);
      const month = page.getByRole("region", { name: "A month" });
      await expect(month.locator(".figure")).toHaveText(exactly(amount(schedule.monthly_income + schedule.monthly_expenses)));
      await expect(month.getByRole("definition")).toHaveText([exactly(signedAmount(schedule.monthly_income)), exactly(signedAmount(schedule.monthly_expenses))]);

      // Payday is first, and says what today has: the move pefigo works out once the day's amounts are typed.
      const payday = page.getByRole("link", { name: /^Payday/ });
      await expect(payday).toContainText(has("Today, 28 February 2026: 1 move between your accounts, of 6 transfers"));
      expect(await page.getByRole("main").getByRole("link").first().textContent()).toMatch(/^Payday/);

      await expect(ways(page).getByRole("link")).toHaveText([/^Transfers.*29 transfers$/, /^Salaries.*2 salaries$/, /^Bills/, has(`${amount(budgetOf(c, TIMES_78).grandTotal)}a month`), /^Cashflows/]);
      for (const [name, path] of [
        ["Transfers", "/money/transfers"],
        ["Salaries", "/money/salaries"],
        ["Bills", "/money/bills"],
        ["Budget", "/money/budget"],
        ["Cashflows", "/money/cashflows"],
      ] as const) {
        await ways(page).getByRole("link", { name: new RegExp(`^${name}`) }).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(places(page).locator("[aria-current]")).toHaveText("Money");
        await page.goBack();
        await expect(page.getByRole("heading", { level: 1, name: "Money" })).toBeVisible();
      }
      await payday.click();
      await expect(page.getByRole("heading", { level: 1, name: "Payday" })).toBeVisible();
      await back(page).click();
      await expect(page.getByRole("heading", { level: 1, name: "Money" })).toBeVisible();

      // A wide window has room for the budget's ring.
      const ring = page.getByRole("region", { name: "Budget" });
      if (size === "wide") await expect(ring.getByRole("list", { name: "Budget" }).getByRole("button")).toHaveCount(c.expect["budget"].categories.length);
      else await expect(ring).toBeHidden();
    });

    test("the Budget has pefigo's categories and entries, each by its share of a month", async ({ page }) => {
      const c = reference(CASE);
      // pefigo has every entry in full. Two of them aren't charged once a month, and count by what they are charged in twelve.
      const { categories, grandTotal } = budgetOf(c, TIMES_78);
      // 296 906,22 in pefigo. "Buffert 16" is 20 100 four times a month, 80 400, and "Ränta 14" is 23 300 once a year, 1 941,67.
      expect(c.expect["budget"].grand_total).toBeCloseTo(296906.2167, 3);
      expect(grandTotal).toBeCloseTo(296906.2167 - 20100 + 80400 - 23300 + 23300 / 12, 3);
      expect(categories.map((category) => category.name)).toEqual(["Boende", "Transport", "Nöje", "Mat"]);
      await openCase(page, c);
      await page.goto("/money/budget");
      const total = page.getByRole("region", { name: "Monthly budget" });
      await expect(total.locator(".figure")).toHaveText(exactly(amount(grandTotal)));
      await expect(total).toContainText(`In ${categories.length} categories`);
      // The ring's list has every category, the largest first.
      await expect(total.getByRole("list", { name: "Budget" }).getByRole("button")).toHaveText(categories.map((category) => has(category.name)));

      const cards = page.locator(".budget-category");
      await expect(cards.locator("h2 > span:nth-child(2)")).toHaveText(categories.map((category) => category.name));
      await expect(cards.locator("h2 > .amount")).toHaveText(categories.map((category) => exactly(amount(category.total))));
      for (const [i, category] of categories.entries()) {
        const entries = cards.nth(i).getByRole("listitem");
        await expect(entries.locator(".budget-what > span:first-child")).toHaveText(category.items.map((item) => item.name));
        await expect(entries.locator(".amount")).toHaveText(category.items.map((item) => exactly(amount(item.amount))));
      }
      // An entry that isn't charged once a month says how its amount comes about, and the others say nothing more.
      await expect(total).toContainText("What isn’t charged once a month counts by its share of a month");
      const why = page.locator(".budget-what > small");
      await expect(why).toHaveText([has(`${amount(20100)} every month on the 7th, 14th, 21st and 28th: 48 times in twelve months`), has(`${amount(23300)} every year on 30 June: once in twelve months`)]);
      await expect(page.getByRole("region", { name: "Transport" }).getByRole("listitem").first()).toContainText(has(`Buffert 16Transfer${amount(20100)} every month on the 7th, 14th, 21st and 28th`));
      await expect(page.getByRole("region", { name: "Transport" }).getByRole("listitem").first().locator(".amount")).toHaveText(exactly(amount(80400)));

      // An entry says what it is, and leads to what is behind it.
      const housing = page.getByRole("region", { name: "Boende" });
      await expect(housing.getByRole("link")).toHaveText([/^HyraBill/, /^Lön ASalary/, /^Gåva 6Transfer/]);
      await housing.getByRole("link", { name: /^Gåva 6/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Gåva 6" })).toBeVisible();
      await page.goBack();
      await page.getByRole("region", { name: "Boende" }).getByRole("link", { name: /^Hyra/ }).click();
      await expect(page).toHaveURL(/\/money\/bills\/item\/[^/]+$/);
      await page.goBack();
      await page.getByRole("region", { name: "Boende" }).getByRole("link", { name: /^Lön A/ }).click();
      await expect(page).toHaveURL(/\/money\/salaries\/[^/]+$/);
      await page.goBack();

      // Picking a category in the ring leaves only that one.
      await total.getByRole("list", { name: "Budget" }).getByRole("button", { name: /Nöje/ }).click();
      await expect(cards).toHaveCount(1);
      await expect(cards).toContainText("Lön B");
      await page.getByRole("button", { name: "Show every category" }).click();
      await expect(cards).toHaveCount(categories.length);

      // As in pefigo, it ends with the cashflows by Account Type.
      await expect(page.getByRole("heading", { name: "Transfers, by account type" })).toBeVisible();
      // Scrolled to the end, the month's total is above them: in a wide window it stays in view next to the list, and no further.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const edges = () => page.evaluate(() => [document.querySelector(".budget-total")!.getBoundingClientRect().bottom, document.querySelector(".budget-flows")!.getBoundingClientRect().top] as const);
      await expect.poll(async () => (await edges())[1]).toBeLessThan(page.viewportSize()!.height);
      const [totalEnds, flowsStart] = await edges();
      expect(totalEnds).toBeLessThanOrEqual(flowsStart);
      await page.getByRole("link", { name: "Cashflows" }).click();
      await expect(page).toHaveURL(/\/money\/cashflows\?by=type$/);
      await expect(page.getByRole("button", { name: "By account type" })).toHaveAttribute("aria-pressed", "true");
    });

    test("Payday shows pefigo's moves for the day, takes the amounts that are typed and keeps what is done", async ({ page, context }) => {
      const c = reference(CASE);
      // What pefigo answered for today once the day's three amounts were entered, and for the 28th of the month after.
      const [entered, later] = [c.expect["transfer_calculator_entered"], c.expect["transfer_calculator_days"][0]];
      expect(entered.transfers).toHaveLength(1);
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openCase(page, c);
      await money(page);
      await page.getByRole("link", { name: /^Payday/ }).click();
      await expect(page.getByLabel("Day", { exact: true })).toHaveValue(c.today);

      // The result is there before anything is typed, counted with what is expected.
      const toMove = page.getByRole("region", { name: "To move" });
      const moves = toMove.getByRole("listitem");
      await expect(moves).toHaveText(movesOf(c, entered));
      await expect(toMove).toContainText("0 of 1 done");
      await expect(toMove).toContainText("Worked out with what is expected for 3 amounts that aren’t typed in yet.");
      const typed = page.getByRole("region", { name: "Amounts to type in" });
      // The names of pefigo's Transfer Templates, also of those inside a group.
      const names = new Map<string, string>();
      const named = (rows: any[]) => rows.forEach((r) => (names.set(r.id, r.name), named(r.members ?? [])));
      named(c.expect["schedule"].rows);
      expect(entered.needs_amount).toHaveLength(3);
      // Every transfer of the day, in the order pefigo charges them.
      const day = page.getByRole("region", { name: "Transfers of the day" }).getByRole("listitem");
      await expect(day).toHaveCount(entered.charged.length + entered.needs_amount.length);
      for (const known of entered.charged) await expect(day.filter({ hasText: names.get(known.id)! }).filter({ hasText: has(amount(known.amount)) }).first()).toBeVisible();
      // And what it does to each account.
      const accounts = page.getByRole("region", { name: "Each account" }).getByRole("row");
      await expect(accounts.filter({ hasText: "Renovering" })).toContainText(has("+20 100 kr"));

      // Typing what the amounts really were: here, what pefigo was given.
      const before = (await written(page)).length;
      for (const need of entered.needs_amount) {
        const input = typed.getByLabel(names.get(need.id)!, { exact: true });
        await expect(input).toHaveAttribute("placeholder", /expected$/);
        await typeAmount(input, String(need.amount).replace(".", ","));
      }
      await expect(toMove).not.toContainText("Worked out with what is expected");
      await expect(moves).toHaveText(movesOf(c, entered));
      for (const need of entered.needs_amount) await expect(day.filter({ hasText: names.get(need.id)! }).filter({ hasText: "typed in" }).filter({ hasText: has(amount(need.amount)) }).first()).toBeVisible();

      // The amount is copied as a bank takes it, and the move ticked off.
      await moves.first().getByRole("button", { name: "Copy 20100" }).click();
      await expect(page.locator(".toast")).toContainText("Copied 20100");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("20100");
      await moves.first().getByLabel("Done").check();
      await expect(toMove).toContainText("All done");

      // It is kept on the device for the day, and nothing of it is stored in the economy.
      await page.reload();
      await expect(toMove).toContainText("All done");
      await expect(moves.first().getByLabel("Done")).toBeChecked();
      await expect(typed.getByRole("textbox").first()).not.toHaveValue("");
      expect((await written(page)).length).toBe(before);

      // Another day has its own: the 28th of next month, with pefigo's moves for it.
      await page.getByLabel("Day", { exact: true }).fill(later.day);
      await expect(page).toHaveURL(new RegExp(`\\?day=${later.day}$`));
      await expect(moves).toHaveText(movesOf(c, later));
      await expect(toMove).toContainText("0 of 1 done");
      await expect(typed.getByRole("textbox").first()).toHaveValue("");
      // The arrows go to the nearest days that have transfers.
      await page.getByRole("button", { name: "The day with transfers after" }).click();
      await expect(page.getByLabel("Day", { exact: true })).not.toHaveValue(later.day);
      await page.getByRole("button", { name: "Back to today" }).click();
      await expect(page.getByLabel("Day", { exact: true })).toHaveValue(c.today);
      await expect(page).toHaveURL(/\/money\/payday$/);
      await expect(toMove).toContainText("All done");
    });

    test("Payday records what the accounts hold after the transfers", async ({ page }) => {
      await page.clock.setFixedTime(new Date(2026, 5, 27, 12));
      await openMade(page, tables());
      // A day without transfers has nothing to do, and leads to one that has.
      await page.goto("/money/payday?day=2026-06-26");
      await expect(page.getByRole("button", { name: "Go to 27 Jun 2026" })).toBeVisible();
      await expect(page.getByRole("region", { name: "2. Record balances" })).toBeHidden();
      await page.getByRole("button", { name: "Go to 27 Jun 2026" }).click();
      await expect(page).toHaveURL(/\/money\/payday$/);

      // The saving is a tenth of what Checking holds after the rent and the streaming.
      const toMove = page.getByRole("region", { name: "To move" });
      const moves = toMove.getByRole("listitem");
      await expect(moves).toHaveText([has(`Checking → to Savings${amount(3087)}`)]);
      await moves.first().getByLabel("Done").check();
      const total = page.getByRole("complementary", { name: "The day’s total" });
      await expect(total).toContainText("Recorded 0 of 2");

      // What is typed afterwards is the balance of the day.
      const before = (await written(page)).length;
      const balances = page.getByRole("region", { name: "2. Record balances" });
      await expect(balances).not.toContainText("The forecast will start");
      await balances.getByLabel("Checking, balance on 27 Jun 2026").focus();
      await page.keyboard.type("27784");
      await page.keyboard.press("Enter");
      await expect(balances.getByLabel("Savings, balance on 27 Jun 2026")).toBeFocused();
      await page.keyboard.type("103087");
      await page.keyboard.press("Enter");
      await expect(total).toContainText("Recorded 2 of 2");
      await expect.poll(async () => (await written(page)).slice(before).map((edit) => [edit.type, edit.fields["date"], edit.fields["amount"]])).toEqual([["balance", "2026-06-27", "27784"], ["balance", "2026-06-27", "103087"]]);

      // It changes nothing about the transfers that were made, and both are there when the page is opened again.
      await expect(moves).toHaveText([has(`Checking → to Savings${amount(3087)}`)]);
      await page.reload();
      await expect(toMove).toContainText("All done");
      await expect(total).toContainText("Recorded 2 of 2");
      await page.goto("/balances?day=2026-06-27");
      await expect(page.getByLabel("Checking, balance on 27 Jun 2026")).toHaveValue(exactly("27 784"));
      // The Net Worth has them at once.
      await places(page).getByRole("link", { name: "Overview" }).click();
      await expect(page.getByRole("region", { name: "Net worth", exact: true })).toContainText(has(amount(27784 + 103087)));
    });

    test("the Cashflows are drawn and listed, by account and by account type", async ({ page }) => {
      const c = reference(CASE);
      await openCase(page, c);
      await page.goto("/money/cashflows");
      const by = page.getByRole("group", { name: "Group by" });
      await expect(by.getByRole("button", { name: "By account", exact: true })).toHaveAttribute("aria-pressed", "true");

      for (const [button, recorded] of [
        ["By account", c.expect["cashflows"].by_account],
        ["By account type", c.expect["cashflows"].by_account_type],
      ] as const) {
        await by.getByRole("button", { name: button, exact: true }).click();
        await expect(by.getByRole("button", { name: button, exact: true })).toHaveAttribute("aria-pressed", "true");
        const links: any[] = recorded.links;
        const used = new Set(links.flatMap((l) => [l.source, l.target]));
        // The diagram has a node for everything that money comes from or goes to, and a band for every flow.
        const nodes = page.locator(".chart-flow-node");
        await expect(nodes).toHaveCount(used.size);
        await expect(page.locator(".chart-flow-link")).toHaveCount(links.length);
        await expect(page.locator(".chart-flow-bar")).toHaveCount(used.size);
        // And the list has every flow, with its amount and its transfers.
        const list = page.getByRole("region", { name: "Every flow" });
        await expect(list.getByRole("listitem")).toHaveCount(links.length);
        for (const link of links) {
          const from = list.getByRole("group", { name: `From ${link.source}`, exact: true });
          await expect(from.getByRole("listitem").filter({ hasText: `to ${link.target}` }).filter({ hasText: has(amount(link.value)) }).filter({ hasText: link.label })).toHaveCount(1);
        }
        // Tapping a node says what goes in and out of it.
        const income = nodes.filter({ hasText: /^Income/ });
        await income.click();
        await expect(page.locator(".chart-readout")).toContainText(has(`Out ${amount(links.filter((l) => l.source === "Income").reduce((sum, l) => sum + l.value, 0))}`));
        // The arrow keys go from node to node.
        await income.focus();
        await page.keyboard.press("ArrowRight");
        const focused = () => page.evaluate(() => document.activeElement?.querySelector("span")?.textContent ?? "");
        const reached = await focused();
        expect(reached).not.toBe("Income");
        expect(used.has(reached)).toBe(true);
        await page.keyboard.press("ArrowLeft");
        expect(await focused()).not.toBe(reached);
      }
      await expect(page).toHaveURL(/\?by=type$/);
      // The grouping is in the address, and stays.
      await page.reload();
      await expect(by.getByRole("button", { name: "By account type", exact: true })).toHaveAttribute("aria-pressed", "true");
    });
  });
}

test("a transfer that is left out of the Cashflows says so on its page, and any transfer can be", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  // A meal card that an employer fills, which the household as it is read here leaves out of the Cashflows.
  const made = tables();
  made["transfer_template"]!.push(row.transfer("transfer-card-0123456789abcdef01", { name: "Matkort", to_account_id: "acc-savings-002", amount_fixed: "fixed(2000)", recurrence: "*-*-25", start_date: 20089 }));
  await openMade(page, made);
  await page.goto("/money/cashflows");
  const list = page.getByRole("region", { name: "Every flow" });
  const picture = page.locator(".cashflow-picture");
  await expect(list.getByRole("group", { name: "From Income" })).toContainText("Acme, Pay");
  await expect(list).not.toContainText("Matkort");
  // The screen says that it is, and leads to where that is decided.
  await expect(picture).toContainText("1 transfer is left out, as its page says: Matkort.");
  await picture.getByRole("link", { name: "Matkort" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Matkort" })).toBeVisible();
  const leaveOut = page.getByLabel("Leave out of Cashflows", { exact: true });
  await expect(leaveOut).toBeChecked();
  await leaveOut.uncheck();
  await lastWritten(page, "transfer", { noCashflow: false });
  await page.goBack();
  await expect(list.getByRole("group", { name: "From Income" })).toContainText("to Savings");
  await expect(list.getByRole("group", { name: "From Income" })).toContainText("Matkort");
  await expect(picture).not.toContainText("left out");

  // Any other transfer can say the same, whatever its name: without the rent, less leaves Checking.
  const fromChecking = list.getByRole("group", { name: "From Checking" });
  await expect(fromChecking).toContainText("Rent");
  await page.goto("/money/transfers");
  await page.locator(".transfer-row", { hasText: "Rent" }).first().click();
  await expect(page.getByLabel("Leave out of Cashflows", { exact: true })).not.toBeChecked();
  await page.getByLabel("Leave out of Cashflows", { exact: true }).check();
  await lastWritten(page, "transfer", { noCashflow: true });
  await page.goto("/money/cashflows");
  await expect(picture).toContainText("1 transfer is left out, as its page says: Rent.");
  await expect(fromChecking).not.toContainText("Rent");
});

test("a Bill in a currency without a rate: every screen says so in plain words with the way to the rates, and what is stored can still be opened", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  const made = tables();
  made["bill_amount"]!.push(row.billAmount("billamount-usd-0123456789abcdef0", "bill-power-0123456789abcdef01234", { amount: "fixed(20)", start_date: dayOf("2026-01-01"), currency: "USD" }));
  // The rate server can't be reached.
  await page.route("https://api.frankfurter.dev/**", (route) => route.abort());
  await openMade(page, made);
  const note = page.getByRole("main").getByRole("alert");
  for (const [path, what] of [
    ["/money", "A month’s income and expenses"],
    ["/money/transfers", "The transfers"],
    ["/money/budget", "The budget"],
    ["/money/cashflows", "The cashflows"],
    ["/money/payday?day=2026-06-25", "The day’s transfers"],
  ] as const) {
    await page.goto(path);
    await expect(note).toHaveText(`${what} can’t be worked out: a Bill is in USD, and there is no exchange rate from USD to SEK yet. Exchange rates`);
    await expect(note.getByRole("link", { name: "Exchange rates" })).toHaveAttribute("href", "/more/currency");
  }
  // Payday still records balances.
  await expect(page.getByRole("heading", { name: "2. Record balances" })).toBeVisible();
  await expect(page.getByLabel(/^Checking, balance on 25.Jun.2026$/)).toBeVisible();
  // The Overview's budget says the same, and pefigo's chain of what it was doing is nowhere.
  await page.goto("/");
  const budget = page.getByRole("region", { name: "Monthly budget" });
  await expect(budget.getByRole("alert")).toHaveText("The budget can’t be worked out: a Bill is in USD, and there is no exchange rate from USD to SEK yet. Exchange rates");
  await expect(page.getByRole("main")).not.toContainText("loading transfer schedule");

  // The transfers, the Salaries and the Bill accounts stay on screen by name, without a number, and each opens.
  await page.goto("/money/transfers");
  const list = page.locator(".transfer-list");
  await expect(list.getByRole("region").locator("h2")).toHaveText(["Transfers", "Salaries", "Bill accounts"]);
  await expect(list.getByRole("region", { name: "Transfers", exact: true }).getByRole("link")).toHaveCount(12);
  await expect(list.getByRole("region", { name: "Salaries" }).getByRole("link")).toHaveText(["AcmeIncome → CheckingEvery month on the 25th"]);
  await expect(list.locator(".amount")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "A month" })).toHaveCount(0);
  await list.getByRole("region", { name: "Bill accounts" }).getByRole("link", { name: /^Home/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await back(page).click();

  // With a rate, typed where the note leads, the list and its sums are back.
  await note.getByRole("link", { name: "Exchange rates" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Currency" })).toBeVisible();
  await typeAmount(page.getByLabel("1 USD costs", { exact: true }), "10");
  await back(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Transfers" })).toBeVisible();
  await expect(note).toHaveCount(0);
  await expect(page.getByRole("region", { name: "A month" })).toBeVisible();
});

test("a gross Salary whose tax table isn't on the device, offline: the transfers say so, and are worked out when trying again has fetched it", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  // Skatteverket can't be reached, and then it can.
  let down = true;
  await page.route("https://skatteverket.entryscape.net/**", async (route) => {
    if (down) return route.abort();
    const rates = new URL(route.request().url()).pathname.endsWith("/c67b320b-ffee-4876-b073-dd9236cd2a99");
    const results = rates ? [{ kommun: "NORDVIK", församling: "NORDVIKS", "summa, inkl. kyrkoavgift": "33.10", "summa, exkl. kyrkoavgift": "32.05" }] : [{ tabellnr: "32", "antal dgr": "30%", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "", "kolumn 1": "30", "kolumn 5": "34" }];
    return route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results, resultCount: results.length }) });
  });
  const made = tables();
  made["salary"] = [row.salary("salary-acme-0123456789abcdef0123", { name: "Acme", to_account_id: "acc-checking-01", is_gross: true, kommun: "NORDVIK", forsamling: "NORDVIKS" })];
  await openMade(page, made);
  await page.goto("/money/transfers");
  const note = page.getByRole("main").getByRole("alert");
  await expect(note).toContainText("A gross Salary needs");
  await expect(note).toContainText("from Skatteverket, and it isn’t on this device yet. It is fetched the next time the device is online, and the transfers are worked out then.");
  await expect(note).not.toContainText("generating salary transfer templates");
  // The Salary is a tap away meanwhile.
  await expect(page.getByRole("region", { name: "Salaries" }).getByRole("link", { name: /^Acme/ })).toBeVisible();

  down = false;
  await note.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "A month" })).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("on a phone, Payday leads to each of its parts, and nothing is in the way of an amount that is typed", async ({ page }) => {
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
  await page.clock.setFixedTime(new Date(2026, 5, 25, 12));
  await openMade(page, tables());
  await page.goto("/money/payday");
  // The day's total belongs to the balances: it isn't there while the transfers are made.
  const total = page.getByRole("complementary", { name: "The day’s total" });
  await expect(page.getByRole("region", { name: "To move" })).toBeInViewport();
  await expect(page.getByRole("heading", { name: "2. Record balances" })).not.toBeInViewport();
  await expect(total).not.toBeInViewport();
  await page.getByRole("button", { name: "2. Balances" }).click();
  await expect(page.getByRole("heading", { name: "2. Record balances" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "2. Balances" })).not.toBeInViewport();

  // With them it is at the bottom of the window, right above the places and as wide as the window.
  await expect(total).toBeInViewport({ ratio: 1 });
  const [bar, bottom] = [(await total.boundingBox())!, (await places(page).boundingBox())!];
  expect(Math.abs(bar.y + bar.height - bottom.y)).toBeLessThanOrEqual(1);
  expect(bar.width).toBe(page.viewportSize()!.width);
  // The day's total makes way for the keys of an amount that isn't a balance, and has those of one that is.
  await page.getByLabel("Top-up", { exact: true }).focus();
  await keyboard(300);
  await expect(page.getByRole("group", { name: "Signs" })).toBeVisible();
  await expect(total).toBeHidden();
  await page.getByLabel("Checking, balance on 25 Jun 2026").focus();
  await expect(total.getByRole("group", { name: "Signs" })).toBeVisible();
  // They are right above the keyboard.
  await expect.poll(async () => { const box = (await total.boundingBox())!; return Math.round(box.y + box.height); }).toBe(page.viewportSize()!.height - 300);
  await page.getByLabel("Checking, balance on 25 Jun 2026").blur();
  await keyboard(0);
  await expect(total).toBeVisible();
});

test("Payday's moves are whole numbers, whatever the amounts are", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openMade(page, tables());
  await page.goto("/money/payday?day=2026-06-25");
  const moves = page.getByRole("region", { name: "To move" }).getByRole("listitem");
  await expect(moves).toContainText(has("1 500 kr"));
  await typeAmount(page.getByLabel("Top-up", { exact: true }), "1800,75");
  await expect(moves).toContainText(has("1 801 kr"));
  // No fraction is left in what the page says of the day. The field keeps what was typed.
  await expect(page.getByRole("main")).not.toContainText(/\d,\d/);
  await expect(page.getByLabel("Top-up", { exact: true })).toHaveValue(/1\s?800,75/);
  await moves.getByRole("button", { name: "Copy 1801" }).click();
  await expect(page.locator(".toast")).toContainText("Copied 1801");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("1801");
});

test("Payday suggests what the accounts that money is spent from should hold, and records it only when told to", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 25, 12));
  const made = tables();
  const [card, bills] = ["acc-card-000001", "acc-bills-00001"];
  const filled = { from_account_id: "acc-checking-01", recurrence: "*-*-25", priority: 2, start_date: dayOf("2025-01-01") };
  const spent = { recurrence: "*-*-27", start_date: dayOf("2025-01-01"), amount_type: "percent", amount_fixed: "fixed(0)", amount_percent: 1 };
  made["account"]!.push(row.account(card, { name: "Card" }), row.account(bills, { name: "Bills" }));
  made["account_snapshot"]!.push(row.snapshot(card, dayOf("2026-06-01"), "fixed(0)"), row.snapshot(bills, dayOf("2026-06-01"), "fixed(700)"));
  made["transfer_template"]!.push(
    row.transfer("transfer-card-0123456789abcdef01", { ...filled, name: "To the card", to_account_id: card, amount_fixed: "fixed(4000)" }),
    row.transfer("transfer-bills-0123456789abcdef0", { ...filled, name: "To the bills", to_account_id: bills, amount_fixed: "fixed(9000)" }),
    row.transfer("transfer-spent-0123456789abcdef0", { ...spent, name: "Spent", from_account_id: card }),
    row.transfer("transfer-paid-0123456789abcdef01", { ...spent, name: "Paid", from_account_id: bills }),
  );
  await openMade(page, made);
  await page.goto("/money/payday");
  const balances = page.getByRole("region", { name: "2. Record balances" });
  const total = page.getByRole("complementary", { name: "The day’s total" });
  const field = (name: string) => balances.getByLabel(`${name}, balance on 25 Jun 2026`);
  await expect(total).toContainText("Recorded 0 of 4");
  // The 700 from 1 June are still there, as nothing was paid since.
  await expect(field("Bills")).toHaveAttribute("placeholder", exactly("9 700"));
  await expect(field("Card")).toHaveAttribute("placeholder", exactly("4 000"));
  await expect(balances.getByText("Suggested.")).toHaveCount(2);

  // One that is off is typed over, and the button records the other.
  await expect(balances.getByRole("button", { name: "Record 2 suggested balances" })).toBeVisible();
  const before = (await written(page)).length;
  await field("Card").fill("4250");
  await field("Card").blur();
  await balances.getByRole("button", { name: "Record 1 suggested balance" }).click();
  await expect(total).toContainText("Recorded 2 of 4");
  await expect(balances.getByRole("button", { name: /suggested/ })).toBeHidden();
  await expect.poll(async () => (await written(page)).slice(before).map((edit) => edit.fields["amount"])).toEqual(["4250", "9700"]);
  // The accounts without one can still be the same as last time.
  await expect(balances.getByRole("button", { name: "Same as last time for the other 2" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(balances.getByRole("button", { name: "Record 1 suggested balance" })).toBeVisible();
});
