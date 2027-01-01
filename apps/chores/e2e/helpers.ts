import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { logIn } from "platform/e2e/helpers.ts";

export { deviceWithPasskeys, goOffline, leavesAccount, openedAgain, reachesAccount, synced, unique } from "platform/e2e/helpers.ts";

/** Signs in on a device of its own, or the given one. */
export async function signIn(on: Browser | BrowserContext, name: string, path = "/account"): Promise<Page> {
  const context = "newContext" in on ? await on.newContext() : on;
  const page = await context.newPage();
  await page.goto(path);
  // An invitation leads to the screen for signing in by itself, and says who it's from there.
  if (path.startsWith("/invite")) await page.waitForURL(/\/signin\?/);
  await page.getByRole("link", { name: "Sign in" }).first().click();
  await logIn(page, name);
  await expect(page.getByRole("banner")).toBeVisible();
  return page;
}

/** Makes a list, opens it and returns its address. */
export async function newList(page: Page, name: string): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "New list" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create list" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Adds a chore to the open list, which is due at once. */
export async function add(page: Page, name: string, interval = "1w"): Promise<void> {
  await page.getByRole("link", { name: "New chore" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Time between").fill(interval);
  await page.getByRole("button", { name: "Add chore" }).click();
  await expect(tick(page, name)).toBeVisible();
}

/** The button that says that a chore is done. */
export const tick = (page: Page, name: string): Locator => page.getByRole("button", { name: `Done: ${name}`, exact: true });

/** The chores in a group, such as "Today". */
export const group = (page: Page, title: string): Locator => page.locator("details").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
