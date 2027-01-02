// Phones, down to the smallest, with names as long as people make them: no
// screen is wider than the window, and the Log button is in sight. Nothing here
// is anyone's data.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { importFile, signIn, start, unique } from "./helpers.ts";

const LONG_EXERCISE = "Single-Arm Dumbbell Row with a Pause at the Top (Left Side First)";
const LONG_ROUTINE = "Pull day (heavy deadlifts, then back and biceps)";
const DAY = 86_400_000;

/** Two routines and three workouts by them, one of them from another year, so that its day is written out in full. */
function longNames(): object[] {
  const now = Date.now();
  const names = ["Deadlift", LONG_EXERCISE, "Pull-Up", "Squat", "Overhead Press"];
  const ids = ["ex-deadlift", "ex-single-arm-dumbbell-row-with-a-pause-at-the-top-left-side-first", "ex-pull-up", "ex-squat", "ex-overhead-press"];
  const records: object[] = names.map((name, i) => ({ id: ids[i], type: "exercise", name, updatedAt: 1 }));
  const routines = [
    { id: "routine-pull", name: LONG_ROUTINE, exercises: ids.slice(0, 3) },
    { id: "routine-legs", name: "Legs and shoulders, the long way round", exercises: ids.slice(3) },
  ];
  routines.forEach((routine, i) => records.push({ ...routine, type: "routine", createdAt: 1 + i, updatedAt: 1 + i }));
  [400, 9, 2].forEach((daysAgo, n) => {
    const routine = routines[n % 2]!;
    const startedAt = now - daysAgo * DAY;
    records.push({ id: `workout-${n}`, type: "session", startedAt, endedAt: startedAt + 83 * 60_000, routineId: routine.id, plan: routine.exercises, updatedAt: startedAt });
    routine.exercises.forEach((exerciseId, e) => {
      // The heaviest of them are as long as a set gets: "142.5 × 12".
      const sets = [
        { weight: exerciseId === "ex-pull-up" ? 0 : 60, reps: 10, warmup: exerciseId !== "ex-pull-up" },
        ...[0, 1, 2, 3].map(() => ({ weight: exerciseId === "ex-pull-up" ? 0 : 142.5 + 2.5 * n, reps: 12, warmup: false })),
      ];
      sets.forEach((set, i) => records.push({ id: `set-${n}-${e}-${i}`, type: "set", sessionId: `workout-${n}`, exerciseId, ...set, at: startedAt + (e * 10 + i) * 60_000, updatedAt: startedAt }));
    });
  });
  return records;
}

/**
 * What doesn't fit: how much wider than the window the page is, and everything
 * that cuts off or scrolls what is in it sideways. A row that is meant to
 * scroll, and a line that ends in three dots, are as they should be.
 */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const meant = (e: Element) => e.matches(".one-row, .last-sets, input") || getComputedStyle(e).textOverflow === "ellipsis";
    const cut = [...document.querySelectorAll("#app, #app *, dialog, dialog *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && !meant(e));
    return [document.documentElement.scrollWidth - document.documentElement.clientWidth, ...cut.map((e) => `${e.tagName}.${e.className} ${e.textContent!.slice(0, 40)}`)];
  });

/** Whether all of something is inside the window, from side to side. */
async function inWindow(page: Page, what: Locator): Promise<void> {
  const box = (await what.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 0.5);
}

/** How many lines a text takes, whatever the height of what it is in. */
const lines = (what: Locator) =>
  what.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    return new Set([...text.getClientRects()].map((line) => Math.round(line.top))).size;
  });

const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("link");

for (const size of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 412, height: 839 },
]) {
  test.describe(`on a phone of ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test("no screen is wider than the window, however long the names are", async ({ page }) => {
      await importFile(page, { app: "workout", version: 1, records: longNames() });
      await expect(page.getByText("Imported 50 records")).toBeVisible();
      const fits = async () => expect(await tooWide(page)).toEqual([0]);
      const open = async (path: string, heading: string | RegExp) => {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await fits();
      };

      // The overview: a routine to start, and others to start instead.
      await page.goto("/");
      await expect(page.getByRole("button", { name: /^Start Legs and shoulders/ })).toBeVisible();
      await fits();
      // Every tab is in the window and big enough for a thumb, with its word on one line.
      await expect(tabs(page)).toHaveText(["Overview", "Workouts", "Exercises", "Routines", "Account"]);
      for (const tab of await tabs(page).all()) {
        await inWindow(page, tab);
        expect((await tab.boundingBox())!.width).toBeGreaterThanOrEqual(44);
        const word = tab.locator("span");
        expect(await lines(word)).toBe(1);
        expect((await word.boundingBox())!.width).toBeLessThanOrEqual((await tab.boundingBox())!.width);
      }

      await open("/session", "Workouts");
      await page.getByRole("button", { name: "Add past workout" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await fits();
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("region", { name: "Workouts" }).getByRole("link").first().click();
      await expect(page.getByRole("button", { name: "Delete workout" })).toBeVisible();
      await fits();
      for (const field of ["Date", "Started", "Length"]) await inWindow(page, page.getByLabel(field));
      await open("/exercises", "Exercises");
      await page.getByRole("link", { name: LONG_EXERCISE }).click();
      await expect(page.getByRole("heading", { level: 1, name: LONG_EXERCISE })).toBeVisible();
      await fits();
      // The measure that's chosen starts where everything else does.
      const chosen = (await page.getByRole("group", { name: "Measure" }).getByRole("button", { pressed: true }).boundingBox())!;
      expect(chosen.x).toBeGreaterThanOrEqual((await page.getByRole("heading", { level: 1 }).boundingBox())!.x - 0.5);
      await page.getByRole("button", { name: "Rename or merge" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await fits();
      await open("/exercises/ex-pull-up", "Pull-Up");
      await open("/account", "Account");

      await open("/routines", "Routines");
      await expect(page.getByText("Up next")).toBeVisible();
      expect(await lines(page.getByText("Up next"))).toBe(1);
      await open("/routines/routine-pull", "Routine");
      await open("/routines/routine-pull/add", "Add exercises");

      // A workout by the routine with the long name, at the exercise with the long name.
      await page.goto("/");
      await page.getByRole("button", { name: LONG_ROUTINE, exact: true }).click();
      await expect(page.getByRole("button", { name: "Exercise: Deadlift" })).toBeVisible();
      const log = page.getByRole("button", { name: /^Log / });
      const before = await log.boundingBox();
      await page.getByRole("button", { name: /^Next ›/ }).click();
      await expect(page.getByRole("button", { name: `Exercise: ${LONG_EXERCISE}` })).toBeVisible();
      await log.click();
      await expect(page.getByRole("status")).toHaveText("Logged 60 × 10");
      await fits();
      // The Log button is where it was, whole and in sight.
      expect(await log.boundingBox()).toEqual(before);
      await inWindow(page, log);
      expect(before!.y + before!.height).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => scrollY)).toBe(0);

      await page.getByRole("button", { name: /^Edit set 1/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await fits();
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
      // Another exercise instead of the one with the long name, which the picker's title has.
      await page.getByRole("button", { name: /^Next ›/ }).click();
      await page.getByRole("button", { name: /^Exercise: / }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Instead of Pull-Up" })).toBeVisible();
      await fits();
      await page.getByRole("link", { name: "Back" }).click();
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page.getByRole("button", { name: "Resume workout" })).toBeVisible();
      await fits();
    });
  });
}

test.describe("on the smallest phone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("a screen's title has the room beside it", async ({ browser }) => {
    const page = await signIn(browser, unique("small"));
    await page.goto("/account/delete");
    const title = page.getByRole("heading", { level: 1, name: "Delete account" });
    await expect(title).toBeVisible();
    expect(await lines(title)).toBe(1);
    expect(await tooWide(page)).toEqual([0]);
    // It's still in the middle, and the way back is as big as a finger.
    const box = (await title.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - 160)).toBeLessThanOrEqual(1);
    expect((await page.getByRole("link", { name: "Back" }).boundingBox())!.width).toBeGreaterThanOrEqual(44);
  });
});

test.describe("in the narrowest window that has a sidebar", () => {
  test.use({ viewport: { width: 1000, height: 750 }, isMobile: false, hasTouch: false });

  test("the sidebar's main button says all of what it does", async ({ page }) => {
    await start(page, "Squat");
    await page.getByRole("link", { name: "Back" }).click();
    const resume = page.getByRole("complementary").getByRole("button", { name: "Resume workout" });
    await expect(resume).toBeVisible();
    // On one line or two, none of it is cut off.
    expect(await resume.locator("span").evaluate((text) => text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight)).toBe(true);
    const box = (await resume.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual((await page.getByRole("complementary").boundingBox())!.width);
  });
});
