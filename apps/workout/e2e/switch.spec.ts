import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { logSet, synced, unique } from "./helpers.ts";
import { loginUrl } from "./playwright.config.ts";

// These start in the app before this one, and get the new one the way people do:
// the server is replaced, and the browser finds out by itself. cloudflare/check.js
// replaces the server in Cloudflare's runtime.
const url = "http://localhost:8101";
test.use({ baseURL: url });
test.describe.configure({ mode: "serial" }); // there's one address

let server: ChildProcess;
let database: string;

async function run(program: "before" | "workout"): Promise<void> {
  server = spawn(`./${program}`, {
    cwd: join(import.meta.dirname, ".."),
    env: {
      WORKOUT_URL: url,
      WORKOUT_ADDR: new URL(url).host,
      WORKOUT_DB: database,
      WORKOUT_OIDC_ISSUER: loginUrl,
      WORKOUT_OIDC_CLIENT_ID: "workout",
      WORKOUT_OIDC_CLIENT_SECRET: "dev-secret",
    },
  });
  await expect.poll(() => fetch(`${url}/healthz`).then((r) => r.ok, () => false)).toBe(true);
}

async function stop(): Promise<void> {
  if (server.exitCode !== null) return;
  const ended = new Promise((ok) => server.once("exit", ok));
  server.kill();
  await ended;
}

test.beforeEach(async () => {
  database = join(mkdtempSync(join(tmpdir(), "workout-switch-")), "test.db");
  await run("before");
});
test.afterEach(stop);

/** Opens the old app, and signs in if there's a name. */
async function openOld(browser: Browser, name?: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready)); // waitForFunction wouldn't wait for it
  if (name) {
    await page.getByRole("button", { name: "Sign in to sync" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Synced")).toBeVisible();
  }
  return page;
}

/** Logs a workout with one set, in the app that's open. */
async function workout(page: Page, weight: number, first = false): Promise<void> {
  await page.getByRole("button", { name: "Start workout" }).click();
  if (first) await page.getByRole("button", { name: /^Squat/ }).click();
  await logSet(page, weight, 5);
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("button", { name: "Back" }).click();
}

/** Replaces the server, and has the browser fetch the new app. It then opens the next time. */
async function update(page: Page): Promise<void> {
  await stop();
  await run("workout");
  await page.reload();
  // Playwright's waitForFunction doesn't wait for a promise's answer.
  await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([expect.not.stringMatching(/^workout-v\d+$/)]);
}

const card = (page: Page, weight: number) => page.getByRole("button", { name: new RegExp(`^Today.*Squat.*${weight} × 5`) });

test("what was logged without a connection survives the switch", async ({ browser }) => {
  const name = unique("Kim");
  const phone = await openOld(browser, name);
  await workout(phone, 60, true);
  await expect(phone.getByText("Synced")).toBeVisible();
  // The phone is offline while the server is replaced, and the app is opened again only after it.
  await stop();
  await workout(phone, 70);
  await expect(phone.getByText(/waiting to sync/)).toBeVisible();
  await update(phone);
  // The old app still runs on the new server, which takes nothing from it.
  await workout(phone, 80);
  await expect(phone.getByText(/waiting to sync/)).toBeVisible();

  // The new app starts without a connection, with everything.
  await phone.context().setOffline(true);
  await phone.reload();
  const dialog = phone.getByRole("dialog");
  await expect(dialog).toContainText("It brought over 2 workouts");
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(card(phone, 60)).toBeVisible();
  await expect(card(phone, 70)).toBeVisible();
  await expect(card(phone, 80)).toBeVisible();
  await phone.context().setOffline(false);
  await synced(phone);
  await expect(phone.getByText("Synced", { exact: true })).toBeVisible();
  await expect(card(phone, 60)).toBeVisible();

  // It isn't said twice, and another device has it all too.
  await phone.reload();
  await expect(card(phone, 70)).toBeVisible();
  await expect(dialog).toBeHidden();
  const laptop = await (await browser.newContext()).newPage();
  await laptop.goto("/");
  await laptop.getByRole("link", { name: "Sign in to sync" }).click();
  await laptop.getByLabel("Name").fill(name);
  await laptop.getByRole("button", { name: "Sign in" }).click();
  await expect(card(laptop, 60)).toBeVisible();
  await expect(card(laptop, 70)).toBeVisible();
  await expect(card(laptop, 80)).toBeVisible();
});

test("a log without an account goes on in the new app, and into the account later", async ({ browser }) => {
  const phone = await openOld(browser);
  await workout(phone, 60, true);
  await update(phone);
  await phone.reload();
  await expect(phone.getByRole("dialog")).toContainText("It brought over 1 workout");
  await phone.getByRole("button", { name: "OK" }).click();
  await expect(card(phone, 60)).toBeVisible();
  await phone.getByRole("link", { name: "Sign in to sync" }).click();
  await phone.getByLabel("Name").fill(unique("Robin"));
  await phone.getByRole("button", { name: "Sign in" }).click();
  await expect(phone.getByRole("link", { name: "Account", exact: true })).toBeVisible();
  await expect(card(phone, 60)).toBeVisible();
  await synced(phone);
});

test("a workout that's going on goes on", async ({ browser }) => {
  const phone = await openOld(browser, unique("Alex"));
  await phone.getByRole("button", { name: "Start workout" }).click();
  await phone.getByRole("button", { name: /^Squat/ }).click();
  await stop(); // the set doesn't reach the server
  await logSet(phone, 60, 5);
  await update(phone);
  await phone.goto("/");
  await expect(phone.getByRole("dialog")).toBeVisible(); // not read yet
  await phone.reload();
  await phone.getByRole("dialog").getByRole("button", { name: "OK" }).click();
  await phone.getByRole("button", { name: "Resume workout" }).click();
  await logSet(phone, 65, 5);
  await expect(phone.getByRole("button", { name: "Edit set 2: 65 × 5" })).toBeVisible();
});
