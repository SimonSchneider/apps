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
  await page.getByRole("link", { name: "Logga in" }).first().click();
  await logIn(page, name);
  await expect(page.getByRole("banner")).toBeVisible();
  return page;
}

/** Opens the form for a new plan and fills it in. */
export async function newPlan(page: Page, options: { name?: string; birthDate?: string } = {}): Promise<string> {
  await page.goto("/new");
  return fillPlan(page, options);
}

/** Fills in the form for a new plan, which is open. The child is Ada, the parents Kim and Robin. */
export async function fillPlan(page: Page, options: { name?: string; birthDate?: string } = {}): Promise<string> {
  await page.getByLabel("Namn").first().fill(options.name ?? "Ada");
  await page.getByLabel("Född, eller beräknad födsel").fill(options.birthDate ?? "2027-01-04");
  const [kim, robin] = [page.getByRole("group", { name: "Ena föräldern" }), page.getByRole("group", { name: "Andra föräldern" })];
  await kim.getByLabel("Namn").fill("Kim");
  await kim.getByLabel("Månadslön").fill("40 000");
  await robin.getByLabel("Namn").fill("Robin");
  await robin.getByLabel("Månadslön").fill("35000 kr");
  await page.getByRole("button", { name: "Skapa planen" }).click();
  await expect(page).toHaveURL(/\/plans\/[^/]+$/);
  return new URL(page.url()).pathname;
}

export async function addPeriod(page: Page, who: string, start: string, end: string, days = 7): Promise<void> {
  await page.getByRole("button", { name: /^Lägg till/ }).first().click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: who }).check();
  await sheet.getByLabel("Första dagen").fill(start);
  await sheet.getByLabel("Sista dagen").fill(end);
  await sheet.getByRole("radio", { name: `${days}`, exact: true }).check();
  await sheet.getByRole("button", { name: /^Lägg till/ }).click();
  await expect(sheet).toBeHidden();
}

