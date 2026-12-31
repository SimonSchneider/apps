import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { logIn } from "platform/e2e/helpers.ts";
import { file, household, type Tables } from "../web/test/made.ts";

export { deviceWithPasskeys, goOffline, openedAgain, synced, unique } from "platform/e2e/helpers.ts";

/** Signs in on a device of its own, or the given one. */
export async function signIn(on: Browser | BrowserContext, name: string, path = "/account"): Promise<Page> {
  const context = "newContext" in on ? await on.newContext() : on;
  const page = await context.newPage();
  await page.goto(path);
  // Invitations lead here by themselves.
  if (!path.startsWith("/invite")) await page.getByRole("link", { name: "Sign in" }).first().click();
  await logIn(page, name);
  await expect(page.getByRole("banner")).toBeVisible();
  return page;
}

/** The five places, which are there once an economy is open. */
export const places = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Makes an empty economy, which opens. */
export async function startEmpty(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Start empty" }).click();
  await expect(places(page)).toBeVisible();
}

/** Chooses a made-up export of pefigo on the import's screen, which then shows what it would do. */
export async function chooseExport(page: Page, tables: Tables = household(), at?: string): Promise<void> {
  await page.getByLabel("Export of pefigo").setInputFiles({ name: "pefigo-export.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file(tables, at))) });
  await expect(page.getByRole("heading", { name: "What importing it does" })).toBeVisible();
}

/** A cell of the row with this name, in a table of figures. */
export const cells = (page: Page, row: string) => page.getByRole("row", { name: new RegExp(`^${row}\\b`) }).getByRole("cell");

/** The two sums that an import is checked by: what the file has, and what the economy has. */
export const sums = (page: Page) => page.getByRole("table", { name: "Every account’s latest balance, added up" }).getByRole("cell");
