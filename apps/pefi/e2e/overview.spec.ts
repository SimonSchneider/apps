// The Overview: pefigo's Dashboard for a reference case, its forecast worked
// out on the device and kept there, and what the screen says when there is
// nothing to show.
import { expect, test, type Page } from "@playwright/test";
import { amount, num, shortDate } from "../web/src/ui/format.ts";
import { household, row } from "../web/test/made.ts";
import { openMade } from "./balances.made.ts";
import { places, sizes, startEmpty } from "./helpers.ts";
import { TIMES_78, budgetOf } from "./budgeted.ts";
import { has, openCase, reference } from "./reference.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * 13 accounts of 4 Account Types and 2 without one, 2 Special Dates, 2
 * planned Events and one that isn't. It is 28 February 2026. The forecast
 * runs to the last Special Date, 9 May 2028, with a point a year: small.
 */
const CASE = "generated/78";

const sums = (page: Page) => page.getByRole("region", { name: "Net worth", exact: true });
const chart = (page: Page) => page.getByRole("region", { name: "Net worth over time" });
const status = (page: Page) => chart(page).getByRole("status");
const overview = async (page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
};
/** The forecast is finished: it says what it is made of, and how long that took here. */
const finished = (page: Page) => expect(status(page)).toContainText(has(`Forecast to ${shortDate("2028-05-09")} · ${num(10000)} futures in `));

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("the Overview of a reference case has pefigo's Net Worth and budget, and a forecast that finishes", async ({ page }) => {
      const c = reference(CASE);
      const { net_worth: worth, account_type_groups: groups } = c.expect["dashboard"];
      await openCase(page, c);
      await overview(page);

      // pefigo's four numbers.
      await expect(sums(page)).toContainText(has(`Net worth${amount(worth.total)}`));
      await expect(sums(page)).toContainText(has(`Assets${amount(worth.assets)}`));
      await expect(sums(page)).toContainText(has(`Liabilities${amount(worth.liabilities)}`));
      // The budget is pefigo's with two entries that aren't charged once a month at their share of a month (budgeted.ts).
      const budgeted = budgetOf(c, TIMES_78);
      await expect(sums(page)).toContainText(has(`Monthly budget${amount(budgeted.grandTotal)}`));
      // And what one comes here to do.
      await expect(sums(page).getByRole("link", { name: "Record balances" })).toHaveAttribute("href", "/balances");
      await expect(sums(page).getByRole("link", { name: "Payday" })).toHaveAttribute("href", "/money/payday");

      // The chart has every Account Type of the Balance History, and the forecast finishes on this device.
      await finished(page);
      await expect(status(page)).toContainText("on this device");
      await expect(status(page).getByRole("progressbar")).toHaveCount(0);
      const names = c.expect["dashboard"].balance_history_chart.series.map((s: any) => s.name);
      for (const name of names) await expect(chart(page).locator(".chart-legend-name").filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1);
      await expect(chart(page).getByText(has("80 % of outcomes"))).toBeVisible();
      // It continues from the history: the Net Worth of the last recorded day, and a line into the forecast.
      await expect(chart(page).locator(".chart-net .chart-future")).toHaveAttribute("d", /^M[\d. -]+L/);

      // How far ahead is in the address, and five years without one.
      const ranges = chart(page).getByRole("group", { name: "How far ahead" });
      await expect(ranges.getByRole("button", { name: "5 years ahead", exact: true })).toHaveAttribute("aria-pressed", "true");
      // They fit in the window.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      await ranges.getByRole("button", { name: "10 years ahead" }).click();
      await expect(page).toHaveURL(/\/\?range=10$/);
      await expect(ranges.getByRole("button", { name: "10 years ahead" })).toHaveAttribute("aria-pressed", "true");
      await ranges.getByRole("button", { name: "All of the forecast" }).click();
      await expect(page).toHaveURL(/\/\?range=max$/);
      await expect(ranges.getByRole("button", { name: "All of the forecast" })).toHaveAttribute("aria-pressed", "true");
      await ranges.getByRole("button", { name: "5 years ahead", exact: true }).click();
      await expect(page).toHaveURL(/\/$/);

      // The dates of the chart are a list under it: the Special Dates and the planned Events, not the one that isn't planned.
      await expect(chart(page).locator(".forecast-dates summary")).toHaveText(/^2 Special Dates and 2 Events/);
      await chart(page).locator(".forecast-dates summary").click();
      const dates = chart(page).locator(".forecast-dates").getByRole("listitem");
      await expect(dates).toHaveText([has(`FlyttEvent${shortDate("2026-05-19")}`), has(`BarnEvent${shortDate("2027-10-09")}`), has(`Dag 1Special Date${shortDate("2028-02-27")}`), has(`Dag 2Special Date${shortDate("2028-05-09")}`)]);

      // By Account Type, as pefigo's dashboard has it, and the two accounts without one are named.
      const types = page.getByRole("region", { name: "By account type" });
      const typeName = (id: string): string => c.export.tables["account_type"]!.find((t) => t.id === id)!.name;
      for (const group of groups) await expect(types.getByRole("listitem").filter({ hasText: typeName(group.account_type_id) })).toContainText(has(amount(group.total_balance)));
      await expect(types.getByRole("listitem")).toHaveCount(groups.length);
      await expect(types).toContainText("2 accounts without an account type aren’t counted here.");

      // The budget of a month by category, and the way to the Budget.
      const budget = page.getByRole("region", { name: "Monthly budget" });
      for (const category of budgeted.categories) await expect(budget.getByRole("listitem").filter({ hasText: category.name }).first()).toContainText(has(amount(category.total)));
      await budget.getByRole("link", { name: "Open the Budget" }).click();
      await expect(page).toHaveURL(/\/money\/budget$/);
    });
  });
}

test("a finished forecast is there at once after loading again without the network, and an edit starts a new one", async ({ page }) => {
  const c = reference(CASE);
  await openCase(page, c);
  await overview(page);
  await finished(page);
  await expect(status(page)).not.toContainText("kept from");
  const before = await chart(page).locator(".chart-net .chart-future").getAttribute("d");

  // It is kept on the device, by what it was worked out from. Loaded again offline, it is there without being worked out.
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const open = indexedDB.open("pefi-local");
    open.onsuccess = () => {
      const all = open.result.transaction("meta").objectStore("meta").getAllKeys();
      all.onsuccess = () => resolve(all.result.filter((key) => String(key).startsWith("forecast")).length);
    };
  }))).toBeGreaterThan(1);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.context().setOffline(true);
  await page.reload();
  await expect(status(page)).toContainText(has(`${num(10000)} futures in `));
  await expect(status(page)).toContainText("kept from");
  await expect(chart(page).locator(".chart-net .chart-future")).toHaveAttribute("d", before!);

  // A new balance, still offline: the forecast is worked out again, by the Web Worker that the device has, and is another one.
  await places(page).getByRole("link", { name: "Balances" }).click();
  const field = page.getByLabel(/^Buffert, balance on /);
  await field.fill("900000");
  await field.press("Enter");
  await places(page).getByRole("link", { name: "Overview" }).click();
  const worth = c.expect["dashboard"].net_worth.total - 420029.16 + 900000;
  await expect(sums(page)).toContainText(has(`Net worth${amount(worth)}`));
  await finished(page);
  await expect(status(page)).not.toContainText("kept from");
  await expect(chart(page).locator(".chart-net .chart-future")).not.toHaveAttribute("d", before!);
});

test("an economy without accounts says where to start", async ({ page }) => {
  await startEmpty(page);
  await expect(page.getByText("Nothing to see yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Add an account" })).toHaveAttribute("href", "/balances/accounts/new");
  // The check-in says the same, and has no total of nothing.
  await places(page).getByRole("link", { name: "Balances" }).click();
  await expect(page.getByText("There are no accounts yet. Add the first one, and record what it holds.")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "The day’s total" })).toHaveCount(0);
});

test("accounts without a balance: the numbers are there, and the chart's place says what to record", async ({ page }) => {
  await openMade(page, { ...household(), account_snapshot: [], startup_share_account: [], investment_round: [], share_change: [], startup_share_option: [] });
  await overview(page);
  await expect(sums(page)).toContainText(has(`Net worth${amount(0)}`));
  await expect(page.getByText("No balance is recorded yet.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Net worth over time" })).toHaveCount(0);
  await page.getByRole("link", { name: "Record balances" }).last().click();
  await expect(page).toHaveURL(/\/balances$/);
});

test("Special Dates that are close together all have their line and their name in the chart, and the readout stops on them", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  const dates = [
    ["2028-06-01", "Move"],
    ["2028-07-01", "Preschool"],
    ["2028-08-15", "Back at work"],
    ["2036-01-01", "Retirement"],
  ] as const;
  await openMade(page, { ...household(), special_date: dates.map(([date, name], i) => row.specialDate(`day-${i}`, date, { name })), app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "200")] });
  await overview(page);
  // The last of them is more than five years ahead.
  await chart(page).getByRole("button", { name: "10 years ahead" }).click();
  await expect(status(page)).toContainText(has(`Forecast to ${shortDate("2036-01-01")}`));
  // Today, the four Special Dates and the Event, by day. On a phone the three within three months have their names on three lines.
  const marks = chart(page).locator(".chart-marker");
  await expect(marks.locator("line")).toHaveCount(6);
  await expect(marks.locator("text")).toHaveText(["Today", "Event event-apartment", "Move", "Preschool", "Back at work", "Retirement"]);
  const heights = await marks.locator("text").evaluateAll((texts) => texts.map((t) => t.getAttribute("y")));
  expect(new Set(heights.slice(2, 5)).size).toBe(3);

  // With the keys the readout goes from day to day, and names the date it is on.
  const slider = chart(page).getByRole("slider", { name: "Net worth by account type, over time" });
  const when = chart(page).locator(".chart-readout-when");
  await slider.focus();
  for (let i = 0; i < 12 && !(await when.textContent())?.includes("Move"); i++) await slider.press("ArrowRight");
  await expect(when).toContainText(has(`${shortDate("2028-06-01")}`));
  await expect(when).toContainText("Move");
  await slider.press("ArrowRight");
  await expect(when).toContainText("Preschool");
});

test("on a phone a finger that moves sideways over the chart reads it, and one that moves up scrolls the page", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await openMade(page, { ...household(), app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "200")] });
  await overview(page);
  await expect(status(page)).toContainText("futures in");
  const slider = chart(page).getByRole("slider", { name: "Net worth by account type, over time" });
  await slider.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await slider.boundingBox())!;
  const touch = await page.context().newCDPSession(page);
  // An iPhone says that a finger has no force.
  const send = (type: "touchStart" | "touchMove" | "touchEnd", ...at: { x: number; y: number }[]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: at.map((p) => ({ ...p, force: 0 })) });
  const day = async () => Number(await slider.getAttribute("aria-valuenow"));
  const scrolled = () => page.evaluate(() => scrollY);
  const y = box.y + box.height / 2;
  const before = await scrolled();

  await send("touchStart", { x: box.x + box.width * 0.5, y });
  await expect(chart(page).locator(".chart-cross")).toBeVisible();
  const first = await day();
  for (const part of [0.6, 0.7, 0.8]) await send("touchMove", { x: box.x + box.width * part, y });
  await expect.poll(day).toBeGreaterThan(first);
  for (const part of [0.7, 0.6, 0.5]) await send("touchMove", { x: box.x + box.width * part, y });
  await expect.poll(day).toBe(first);
  await send("touchEnd");
  // The day stays selected, and the page stayed where it was.
  await expect(chart(page).locator(".chart-cross")).toBeVisible();
  expect(await day()).toBe(first);
  expect(await scrolled()).toBe(before);

  const x = box.x + box.width / 2;
  await send("touchStart", { x, y });
  for (let i = 1; i <= 6; i++) await send("touchMove", { x, y: y - i * 20 });
  await send("touchEnd");
  await expect.poll(scrolled).toBeGreaterThan(before);
});

test("without a Special Date the history is there, and the chart says what the forecast needs", async ({ page }) => {
  await openMade(page, { ...household(), special_date: [] });
  await overview(page);
  await expect(chart(page).getByRole("slider", { name: "Net worth by account type, over time" })).toBeVisible();
  await expect(chart(page).getByRole("alert")).toContainText("The forecast here runs to your last Special Date, and there is none yet.");
  await expect(chart(page).getByRole("group", { name: "How far ahead" })).toHaveCount(0);
  await chart(page).getByRole("link", { name: "Add a Special Date" }).click();
  await expect(page).toHaveURL(/\/more\/special-dates$/);
});

test("a gross Salary whose tax table isn't on the device, offline: the forecast says so and is worked out when it has come", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  // Skatteverket can't be reached, and then it can: a rate that is table 32 in Nordvik, which takes 30 % of a salary and 34 % of the föräldrapenning of a full parental leave.
  let down = true;
  await page.route("https://skatteverket.entryscape.net/**", async (route) => {
    if (down) return route.abort();
    const rates = new URL(route.request().url()).pathname.endsWith("/c67b320b-ffee-4876-b073-dd9236cd2a99");
    const results = rates ? [{ kommun: "NORDVIK", församling: "NORDVIKS", "summa, inkl. kyrkoavgift": "33.10", "summa, exkl. kyrkoavgift": "32.05" }] : [{ tabellnr: "32", "antal dgr": "30%", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "", "kolumn 1": "30", "kolumn 5": "34" }];
    return route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results, resultCount: results.length }) });
  });
  const gross = "salary-acme-0123456789abcdef0123";
  const tables = household();
  await openMade(page, { ...tables, salary: [row.salary(gross, { name: "Acme", to_account_id: "acc-checking-01", is_gross: true, kommun: "NORDVIK", forsamling: "NORDVIKS" })], special_date: [row.specialDate("day-retirement", "2027-06-01")], app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "200")] });
  await overview(page);
  await expect(chart(page).getByRole("alert")).toContainText("A gross Salary needs");
  await expect(chart(page).getByRole("alert")).toContainText("from Skatteverket, and it isn’t on this device yet.");
  // The history is there all the same.
  await expect(chart(page).getByRole("slider")).toBeVisible();

  down = false;
  await chart(page).getByRole("button", { name: "Try again" }).click();
  await expect(status(page)).toContainText(has(`Forecast to ${shortDate("2027-06-01")} · 200 futures in `), { timeout: 90_000 });
  await expect(chart(page).getByRole("alert")).toHaveCount(0);
});
