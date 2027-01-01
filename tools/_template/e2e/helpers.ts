import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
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

export async function add(page: Page, text: string): Promise<void> {
  await page.getByLabel("Add something").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: text })).toBeVisible();
}
