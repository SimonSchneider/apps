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

/** Makes a property, opens it and returns its address. */
export async function newProperty(page: Page, name: string): Promise<string> {
  await page.goto("/properties");
  await page.getByRole("button", { name: "New property" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create property" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Makes a place in what's open, a property or another place, and opens it. */
export async function newPlace(page: Page, name: string, kind?: string): Promise<string> {
  await page.getByRole("button", { name: /^New place/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill(name);
  if (kind) await sheet.getByLabel("What it is").selectOption({ label: kind });
  await sheet.getByRole("button", { name: "Create place" }).click();
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Makes a thing in the place that's open. */
export async function newThing(page: Page, name: string, make = "", model = ""): Promise<void> {
  await page.getByRole("button", { name: "New thing" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel("Make").fill(make);
  await sheet.getByLabel("Model").fill(model);
  await sheet.getByRole("button", { name: "Create thing" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
}

export async function addFact(page: Page, label: string, value: string): Promise<void> {
  await page.getByLabel("What", { exact: true }).fill(label);
  await page.getByLabel("Is", { exact: true }).fill(value);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("definition").filter({ hasText: value })).toBeVisible();
}

export const picture = (name: string) => new URL(`../web/static/${name}`, import.meta.url).pathname;

export const thumbnails = (page: Page): Locator => page.locator(".photos button");

/** Whether each photo is really on screen, and not only a box for it. */
export const drawn = (images: Locator) => images.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth > 0));

export async function addPhotos(page: Page, ...names: string[]): Promise<void> {
  const before = await thumbnails(page).count();
  await page.getByLabel("Add photos").setInputFiles(names.map(picture));
  await expect(thumbnails(page)).toHaveCount(before + names.length);
}

/** A property with a heat pump in the hall, whose screen is open. Returns its address. */
export async function heatPump(page: Page): Promise<string> {
  await newProperty(page, "The cottage");
  await newPlace(page, "Hall");
  await newThing(page, "Heat pump");
  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  return new URL(page.url()).pathname;
}
