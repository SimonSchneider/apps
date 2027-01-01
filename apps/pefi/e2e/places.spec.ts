import { expect, test, type Page } from "@playwright/test";
import { leavesAccount, places, reachesAccount, signIn, startEmpty, unique } from "./helpers.ts";

const names = ["Overview", "Balances", "Money", "Future", "More"];

/** Goes to each of the five places and back to the first. */
async function visitAll(page: Page): Promise<void> {
  await expect(places(page).getByRole("link")).toHaveText(names);
  for (const name of [...names, "Overview"]) {
    await places(page).getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(places(page).locator("[aria-current]")).toHaveText(name);
  }
}

test("someone new starts empty, without an account, and gets the five places", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Open a saved file")).toBeVisible();
  await expect(places(page)).toBeHidden();
  await startEmpty(page);
  await visitAll(page);

  // On a phone they are a bar along the bottom.
  const bar = (await places(page).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(bar.width).toBe(width);
  expect(Math.round(bar.y + bar.height)).toBe(height);
  expect(bar.height).toBeLessThan(90);

  // It is still there after loading the page again, and offline.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.context().setOffline(true);
  await page.reload();
  await visitAll(page);
});

test.describe("in a wide window", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("the five places are a rail at the side", async ({ page }) => {
    await startEmpty(page);
    await visitAll(page);
    const rail = (await places(page).boundingBox())!;
    expect(rail.x).toBe(0);
    expect(rail.height).toBe(800);
    expect(rail.width).toBeLessThan(120);
    // Nothing of the screen is under it.
    const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
    expect(title.x).toBeGreaterThan(rail.width);
  });
});

test("More leads to sharing, the account, the economies and every setting", async ({ page }) => {
  await startEmpty(page);
  await places(page).getByRole("link", { name: "More" }).click();
  // Each line is a link with its name first and what it is for after it: "Account" is not "Account types".
  for (const [link, heading] of [
    ["Economy and sharing", "Economy and sharing"],
    ["Economies", "Economies"],
    ["Account", "Account"],
    ["Account types", "Account types"],
    ["Categories", "Categories"],
    ["Special Dates", "Special Dates"],
    ["Yearly parameters", "Yearly parameters"],
    ["Currency", "Currency"],
    ["Forecast settings", "Forecast settings"],
    ["Export", "Export"],
  ] as const) {
    await page.getByRole("main").getByRole("link", { name: new RegExp(`^${link}(?! types)`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
    // What is under More still counts as More.
    await expect(places(page).locator("[aria-current]")).toHaveText("More");
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  }
  // Nothing on it is left to build.
  await expect(page.getByText("Not built yet")).toHaveCount(0);
});

test("someone with two economies switches between them", async ({ page }) => {
  await startEmpty(page);
  await page.goto("/more/sharing");
  await page.getByLabel("Name of the economy").fill("Home");
  await page.getByLabel("Name of the economy").blur();
  await page.goto("/more/economies");
  await page.getByRole("button", { name: "Add an economy" }).click();
  await page.getByLabel("Name").fill("Company");
  await page.getByRole("button", { name: "Add the economy" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await page.goto("/more");
  await expect(page.getByRole("heading", { name: "Company" })).toBeVisible();

  await page.getByRole("link", { name: /^Economies/ }).click();
  await expect(page.getByRole("button", { name: /^Company/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Home/ }).click();
  await page.goto("/more");
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  // The device remembers which one was open.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
});

test("every screen leads to the account, and back, also before there is an economy", async ({ page }) => {
  await reachesAccount(page, ["/", "/more/economies"]);
  await page.goto("/");
  await startEmpty(page);
  await reachesAccount(page, ["/", "/balances", "/balances/table", "/balances/accounts", "/money", "/money/payday", "/money/bills", "/future", "/future/forecast", "/more", "/more/sharing", "/more/currency", "/nowhere"]);
});

test("the account has what every app has, and deleting it ends on the start screen", async ({ browser }) => {
  const page = await signIn(browser, unique("Anna"));
  await leavesAccount(page, { saving: "“Save as a file” under More" });
  await expect(page.getByRole("button", { name: "Start empty" })).toBeVisible();
});
