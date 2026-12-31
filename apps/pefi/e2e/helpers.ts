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

/** The two windows a screen is tested in: the phone of the config, and a wide one with a mouse. */
export const sizes = {
  phone: {},
  wide: { viewport: { width: 1280, height: 860 }, isMobile: false, hasTouch: false },
};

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

/** What an edit wrote: the type and the fields, and nothing of what it left alone. */
export interface Written {
  type: string;
  fields: Record<string, unknown>;
}

/**
 * Every edit made on a device that isn't signed in, oldest first, as they wait
 * there for an account. It shows what a field stored, and that it stored
 * nothing else.
 */
export async function written(page: Page): Promise<Written[]> {
  return page.evaluate(async () => {
    const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = fail)));
    const db = await wait(indexedDB.open("pefi-local"));
    const ops = await wait(db.transaction("outbox").objectStore("outbox").getAll());
    db.close();
    return ops.sort((a, b) => (a.stamp < b.stamp ? -1 : 1)).map((op) => ({ type: op.type, fields: op.fields }));
  });
}

/** Waits until the latest edit on such a device is this one. */
export async function lastWritten(page: Page, type: string, fields: Record<string, unknown>): Promise<void> {
  await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type, fields });
}
