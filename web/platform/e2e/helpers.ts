import { randomUUID } from "node:crypto";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { app } from "./config.ts";

/** A name nobody else in the shared database has. */
export const unique = (name: string): string => `${name}-${randomUUID().slice(0, 6)}`;

/**
 * Fills in the login provider's page, and waits until the app is back and works
 * offline. An app that can be used without an account opens again once it knows
 * who has signed in.
 */
export async function logIn(page: Page, name: string, { opensAgain = true } = {}): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (opensAgain) await openedAgain(page);
  await page.waitForFunction((key) => localStorage.getItem(key) !== null, `${app}.user`);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready)); // waitForFunction wouldn't wait for it
}

/** Waits for that. Going elsewhere before it happens would be interrupted by it. */
export async function openedAgain(page: Page): Promise<void> {
  await page.waitForFunction(() => performance.getEntriesByType("navigation").some((n) => (n as PerformanceNavigationTiming).type === "reload"));
}

/** A device that has a screen lock, and whose owner always unlocks it. */
export async function deviceWithPasskeys(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return page;
}

/**
 * Takes the device offline, and has the app notice. Otherwise it does when it
 * next syncs, perhaps for someone else's edit, and the banner then moves the
 * page down while the test taps something.
 */
export async function goOffline(page: Page): Promise<void> {
  await page.context().setOffline(true);
  // Makes it sync. Only one of the open tabs does, and it may be another one.
  for (const tab of page.context().pages()) await tab.evaluate(() => void dispatchEvent(new Event("online")));
  await expect(page.getByText(/^Offline\. /)).toBeVisible();
}

/**
 * Opens an invitation as someone who isn't signed in. It says who it's from and
 * what it's to before the login provider asks for anything, or that it's used up.
 */
export async function readInvitation(browser: Browser, link: string, text: string | RegExp, signIn = "Sign in"): Promise<void> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByRole("link", { name: signIn, exact: true })).toBeVisible();
  expect(page.url()).toContain(new URL(link).pathname.split("/").pop()!);
  await context.close();
}

/**
 * Ends the session as the server would, and checks that the screen says so, with
 * a way to sign in that's big enough for a finger.
 */
export async function endSession(page: Page, { text = "You’re signed out", signIn = "Sign in" } = {}): Promise<Locator> {
  await page.context().clearCookies();
  await page.reload();
  const banner = page.getByRole("status").filter({ hasText: text });
  await expect(banner).toBeVisible();
  const box = (await banner.getByRole("link", { name: signIn }).boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  return banner;
}

/**
 * Waits until the server has all edits, or until this many are stored on the
 * device. Reloading sooner, as no person could, loses the last edit. database is
 * for an app whose databases on the device don't start with its own name.
 */
export async function synced(page: Page, waiting = 0, database = app): Promise<void> {
  await expect.poll(() => page.evaluate(countUnsynced, { app, database })).toBe(waiting);
}

/** Reads the app's own database, as nothing on screen shows this online. */
async function countUnsynced(names: { app: string; database: string }): Promise<number> {
  const { id } = JSON.parse(localStorage.getItem(`${names.app}.user`) ?? '{"id":"local"}');
  const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = fail)));
  const db = await wait(indexedDB.open(`${names.database}-${id}`));
  const n = await wait(db.transaction("outbox").objectStore("outbox").count());
  db.close();
  return n;
}

/**
 * Checks that the account can be opened from each of these screens, and that back leads there again unless it's under a tab.
 * Forms are screens with a button that saves them, which have no way there.
 */
export async function reachesAccount(page: Page, paths: string[], { account = "Account", back = "Back", tabs = [] as string[], forms = [] as string[] } = {}): Promise<void> {
  for (const path of forms) {
    await page.goto(path);
    await expect(page.getByRole("link", { name: back, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: account, exact: true })).toHaveCount(0);
  }
  for (const path of [...paths, ...tabs]) {
    await page.goto(path);
    await page.getByRole("link", { name: account, exact: true }).click();
    await expect(page.getByRole("heading", { name: account, exact: true }).or(page.locator("header").getByText(account, { exact: true }))).toBeVisible();
    await expect(page).toHaveURL(/\/account$/);
    const way = page.getByRole("link", { name: back, exact: true }).or(page.getByRole("button", { name: back, exact: true }));
    if (tabs.includes(path)) {
      await expect(way).toBeHidden();
      continue;
    }
    await way.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
  }
}

/** Whether the server that the page is from lets people sign in with passkeys. */
const passkeysOn = (page: Page): Promise<boolean> => page.evaluate(async () => ((await (await fetch("/auth/options")).json()) as { passkeys: boolean }).passkeys);

/** What the account's screens say, where a test has to find it. An app in another language passes its own. */
const inEnglish = {
  signOut: "Sign out",
  signOutOthers: "Sign out other devices",
  /** A word that only stands where the text is about passkeys, and what their screen is called. */
  passkey: "passkey",
  passkeys: "Passkeys",
  cancel: "Cancel",
  createToken: "Create a backup token",
  deleteAccount: "Delete account",
  deleteMine: "Delete my account",
  /** The app's own button for saving a file, and where it is, as the screen for deleting says it. */
  saving: "“Save a file” under Account",
  deleted: "Your account is deleted",
  /** Today's date as the app writes it, which is how most apps do. */
  today: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
  tokens: "Backup tokens",
};

/**
 * Goes through what every app has under the account, as someone who is signed in,
 * and deletes the account at the end: the screens look and say the same things in
 * every app, each in its own way. It ends on the start screen, which says what happened.
 */
export async function leavesAccount(page: Page, words: Partial<typeof inEnglish> = {}): Promise<void> {
  const t = { ...inEnglish, ...words };
  const color = (part: Locator) => part.evaluate((e) => getComputedStyle(e).color);
  await page.goto("/account");

  // What a section is for stands clear of the button under it.
  const create = page.getByRole("button", { name: t.createToken });
  expect(await create.evaluate((b) => b.getBoundingClientRect().top - b.previousElementSibling!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(8);

  // A date is written the app's way, not the browser's, where 1/8 may be January or August.
  await create.click();
  await expect(page.getByRole("list", { name: t.tokens }).getByRole("listitem")).toContainText(t.today);

  // Where people sign in without passkeys, nothing speaks of them or offers what only they can do.
  if (!(await passkeysOn(page))) {
    await page.getByRole("button", { name: t.signOutOthers }).click();
    const asked = page.getByRole("dialog");
    await expect(asked).toBeVisible();
    await expect(asked).not.toContainText(t.passkey);
    await asked.getByRole("button", { name: t.cancel }).click();
    await page.goto("/account/passkeys");
    await expect(page.getByRole("heading", { name: t.passkeys }).or(page.locator("header").getByText(t.passkeys, { exact: true }))).toBeVisible();
    await expect(page.locator("body")).not.toContainText(t.passkey);
    await expect(page.locator("button:disabled:visible")).toHaveCount(0);
    await page.goto("/account");
  }

  // What deletes the account looks like what the app's own dialog has for deleting, and not like signing out.
  const toDelete = page.getByRole("link", { name: t.deleteAccount });
  const dangerous = await color(toDelete);
  expect(await color(page.getByRole("button", { name: t.signOut, exact: true }))).not.toBe(dangerous);
  await toDelete.click();
  await expect(page.getByText(t.saving)).toBeVisible();
  const mine = page.getByRole("button", { name: t.deleteMine });
  expect(await color(mine)).toBe(dangerous);
  await mine.click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: t.deleteAccount });
  expect(await color(confirm)).toBe(dangerous);
  await confirm.click();
  await expect(page.getByRole("status").filter({ hasText: t.deleted })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
}
