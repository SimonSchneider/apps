import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { logIn } from "platform/e2e/helpers.ts";
import { file, household, type Tables } from "../web/test/made.ts";
import { savedOf } from "../web/test/pefigo.ts";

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

/**
 * Opens a made-up household where the screen offers to open a saved file, as
 * the start does: it becomes a new economy, which is then the one that is
 * open. The household is written as the tables of the reference, or is
 * itself a file of those, and opens as the file that Pefi saves of it.
 */
export async function openFile(page: Page, made: Tables | { tables: Record<string, unknown[]> } = household()): Promise<void> {
  const exported = "tables" in made && !Array.isArray(made.tables) ? made : file(made as Tables);
  await page.getByLabel("Open a saved file").setInputFiles({ name: "pefi.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(savedOf(exported))) });
  await expect(page.getByText("My economy is here, as a new economy.")).toBeVisible();
  await expect(places(page)).toBeVisible();
}

/** Starts from a made-up household on a device that has no economy yet. */
export async function startFrom(page: Page, tables: Tables = household()): Promise<void> {
  await page.goto("/");
  await openFile(page, tables);
}

/** A cell of the row with this name, in a table of figures. */
export const cells = (page: Page, row: string) => page.getByRole("row", { name: new RegExp(`^${row}\\b`) }).getByRole("cell");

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
