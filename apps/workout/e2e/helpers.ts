import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { logIn, synced as syncedIn } from "platform/e2e/helpers.ts";

export { deviceWithPasskeys, leavesAccount, reachesAccount, unique } from "platform/e2e/helpers.ts";

/** Waits until the server has all edits, or until this many are stored on the device. */
export const synced = (page: Page, waiting = 0): Promise<void> => syncedIn(page, waiting, "workout2");

/** A size with room for the sidebar. */
export const WIDE = { viewport: { width: 1400, height: 900 }, isMobile: false, hasTouch: false };

/** Signs in on a device of its own, or the given one. */
export async function signIn(on: Browser | BrowserContext, name: string): Promise<Page> {
  const context = "newContext" in on ? await on.newContext() : on;
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in to sync" }).click();
  await logIn(page, name);
  await expect(page.getByRole("status").getByText(/^Synced$|waiting to sync/)).toBeVisible();
  return page;
}

/** Starts a workout without a routine. The first one ever begins with choosing an exercise. */
export async function start(page: Page, exercise?: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Start workout" }).click();
  if (exercise) await pick(page, exercise);
}

/** Picks an exercise in the list that's open, a new one if need be. */
export async function pick(page: Page, exercise: string): Promise<void> {
  await page.getByRole("searchbox").fill(exercise);
  await page.getByRole("button", { name: new RegExp(`^(Add “)?${exercise}`, "i") }).first().click();
  await expect(page.getByRole("button", { name: `Exercise: ${exercise}` })).toBeVisible();
}

export async function logSet(page: Page, weight: number, reps: number): Promise<void> {
  await page.getByLabel("kg", { exact: true }).fill(String(weight));
  await page.getByLabel("reps", { exact: true }).fill(String(reps));
  await page.getByRole("button", { name: /^Log / }).click();
}

/** The records of a backup: a workout a week, with a heavier squat every time. */
export function backup(weeks: number): object[] {
  const records: object[] = [{ id: "ex-squat", type: "exercise", name: "Squat", updatedAt: 1 }];
  for (let i = 0; i < weeks; i++) {
    const startedAt = Date.now() - (weeks - i) * 7 * 86_400_000;
    records.push({ id: `workout-${i}`, type: "session", startedAt, endedAt: startedAt + 3_600_000, updatedAt: startedAt });
    for (let n = 0; n < 3; n++) {
      records.push({ id: `set-${i}-${n}`, type: "set", sessionId: `workout-${i}`, exerciseId: "ex-squat", weight: 50 + 5 * i, reps: 5, warmup: false, at: startedAt + n * 60_000, updatedAt: startedAt });
    }
  }
  return records;
}

/** Opens a file under Account, and stays there. */
export async function importFile(page: Page, contents: unknown): Promise<void> {
  if (new URL(page.url()).pathname !== "/account") await page.goto("/account");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import backup" }).click();
  await (await chooser).setFiles({ name: "workout.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(contents)) });
}
