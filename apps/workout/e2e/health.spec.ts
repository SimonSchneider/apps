import { expect, test, type Page } from "@playwright/test";
import { backup, importFile, logSet, start } from "./helpers.ts";

interface Asked {
  ask: string;
  workouts?: { id: string; start: number; end: number }[];
  removed?: string[];
}

/** Stands in for the app for iPhone around the web app: keeps what it's asked, and answers as that app does. */
async function inTheApp(page: Page, allowed = true): Promise<void> {
  await page.addInitScript((allowed) => {
    const asked: Asked[] = [];
    const health = {
      async postMessage(message: Asked) {
        asked.push(message);
        if (message.ask === "allow") return { allowed };
        return { saved: [], removed: [], failed: [], there: message.workouts!.length };
      },
    };
    Object.assign(window, { asked, webkit: { messageHandlers: { health } } });
  }, allowed);
}

/** What the app was told about workouts last, since the page loaded. */
const told = (page: Page): Promise<Asked | undefined> => page.evaluate(() => (window as unknown as { asked: Asked[] }).asked.findLast((m) => m.ask === "workouts"));

test("a browser has nothing about Apple Health", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByRole("region", { name: "Backup files" })).toBeVisible();
  await expect(page.getByText("Apple Health")).toBeHidden();
});

test("in the app for iPhone, finished workouts are saved to Apple Health from when it's turned on", async ({ page }) => {
  await inTheApp(page);
  await page.goto("/");
  await importFile(page, { app: "workout", version: 1, records: backup(2) });
  await expect(page.getByText("Imported 9 records")).toBeVisible();
  await page.goto("/account");
  const health = page.getByRole("region", { name: "Apple Health" });
  await health.getByRole("button", { name: "Save workouts to Apple Health" }).click();
  await expect(health).toContainText("Workouts you finish are saved to Apple Health as strength training. 0 are there now.");
  expect(await told(page)).toEqual({ ask: "workouts", workouts: [], removed: [] });

  // The one that's finished next, but not while it's going on.
  await start(page);
  await logSet(page, 80, 5);
  await page.waitForTimeout(1500);
  expect((await told(page))?.workouts).toEqual([]);
  await page.getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await told(page))?.workouts?.length).toBe(1);
  const [workout] = (await told(page))!.workouts!;
  expect(workout!.end).toBeGreaterThan(workout!.start);

  // Earlier ones only if asked for. It's kept across loading the page again.
  await page.goto("/account");
  await expect(health).toContainText("1 is there now.");
  await health.getByRole("button", { name: "Save earlier workouts too" }).click();
  await expect(health).toContainText("3 are there now.");
  await expect(health.getByRole("button", { name: "Save earlier workouts too" })).toBeHidden();
  expect((await told(page))!.workouts!.map((w) => w.id)).toEqual(["workout-0", "workout-1", workout!.id]);

  // A deleted one is named, so that it's deleted there too, until that's undone.
  await page.goto("/session/workout-0");
  await page.getByRole("button", { name: "Delete workout" }).click();
  await expect.poll(async () => (await told(page))?.removed).toEqual(["workout-0"]);
  expect((await told(page))!.workouts!.map((w) => w.id)).toEqual(["workout-1", workout!.id]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await told(page))?.removed).toEqual([]);

  await page.goto("/account");
  await health.getByRole("button", { name: "Stop saving to Apple Health" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Workouts are no longer saved to Apple Health." })).toBeVisible();
  await expect(health.getByRole("button", { name: "Save workouts to Apple Health" })).toBeVisible();
});

test("if Apple Health refuses, nothing is saved, and the app says where to allow it", async ({ page }) => {
  await inTheApp(page, false);
  await page.goto("/account");
  const health = page.getByRole("region", { name: "Apple Health" });
  await health.getByRole("button", { name: "Save workouts to Apple Health" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Apple Health doesn’t let Workout save workouts." })).toBeVisible();
  await expect(health.getByRole("button", { name: "Save workouts to Apple Health" })).toBeVisible();
  expect(await told(page)).toBeUndefined();
});
