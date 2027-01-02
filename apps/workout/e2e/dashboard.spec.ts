import { expect, test } from "@playwright/test";
import { backup, importFile, logSet, start, WIDE } from "./helpers.ts";

test.describe("on a computer", () => {
  test.use(WIDE);
  test.beforeEach(async ({ page }) => {
    await importFile(page, { app: "workout", version: 1, records: backup(5) });
    await expect(page.getByText("Imported 21 records")).toBeVisible();
    await page.getByRole("link", { name: "Overview" }).click();
  });

  test("the sidebar has the account at the bottom, and nothing about backups", async ({ page }) => {
    const side = page.getByRole("complementary");
    await expect(side.getByRole("button", { name: /backup/ })).toHaveCount(0);
    const account = side.getByRole("link", { name: "Account" });
    const box = (await account.boundingBox())!;
    expect(box.y + box.height).toBeGreaterThan(WIDE.viewport.height - 40);
    await account.click();
    await expect(page.getByRole("button", { name: "Export backup" })).toBeVisible();
    await expect(account).toHaveAttribute("aria-current", "page");
  });

  test("sets are edited in a table", async ({ page }) => {
    await page.getByRole("link", { name: "Workouts" }).click();
    const weight = (n: number) => page.getByLabel(`Weight, set ${n}`);
    await expect(weight(1)).toHaveValue("70");
    await weight(1).fill("72.5");
    await weight(1).press("Enter");
    await expect(weight(2)).toBeFocused();
    await weight(2).fill("nonsense");
    await weight(2).press("ArrowUp");
    await expect(weight(2)).toHaveValue("70");
    await expect(weight(1)).toHaveValue("72.5");

    await page.getByRole("button", { name: "Add set" }).click();
    await expect(weight(4)).toBeFocused();
    await page.getByRole("button", { name: "Delete set 1" }).click();
    await expect(weight(4)).toBeHidden();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(weight(1)).toHaveValue("72.5");

    await page.getByLabel("Exercise to add").fill("Row");
    await page.getByRole("button", { name: "Add exercise" }).click();
    await expect(page.getByRole("link", { name: "Row", exact: true })).toBeVisible();
    await page.getByLabel("Length").fill("90");
    await page.getByLabel("Length").press("Enter");
    await expect(page.getByText("Workout time changed")).toBeVisible();
    await expect(page.getByText(/kg · 1 h 30/)).toBeVisible();
  });

  test("a deleted workout comes back to where it was looked at", async ({ page }) => {
    await page.getByRole("link", { name: "Workouts" }).click();
    const rows = page.getByRole("region", { name: "Workouts" }).getByRole("link");
    await rows.nth(1).click();
    const heading = page.getByRole("region", { name: "Workout", exact: true }).getByRole("heading", { level: 1 });
    const day = await heading.textContent();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(rows).toHaveCount(4);
    await expect(heading).not.toHaveText(day!);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows).toHaveCount(5);
    await expect(heading).toHaveText(day!);
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");

    // Elsewhere, Undo brings it back and leaves them where they are.
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("link", { name: "Exercises" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page).toHaveURL(/\/exercises$/);
    await expect(page.getByText(/^5 workouts since /)).toBeVisible();
  });

  test("deleting the workout that's going on leaves nothing of it on the device", async ({ page }) => {
    await page.getByRole("button", { name: "Start workout" }).click();
    await logSet(page, 60, 5);
    await page.getByLabel("kg", { exact: true }).fill("62.5");
    await page.getByRole("link", { name: "Back" }).click();
    expect(await page.evaluate(() => localStorage.getItem("workout.open"))).toContain("62.5");
    await page.getByRole("link", { name: "Workouts" }).click();
    await expect(page.getByText(/^In progress since/)).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Workout deleted")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("workout.open"))).toBeNull();
    // Undone, it goes on with what was dialled in.
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByLabel("kg", { exact: true })).toHaveValue("62.5");
    await expect(page.getByRole("button", { name: "Edit set 1: 60 × 5" })).toBeVisible();
  });

  test("a past workout is added, with the sets of another", async ({ page }) => {
    await page.getByRole("link", { name: "Workouts" }).click();
    await page.getByRole("button", { name: "Add past workout" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Copy sets from").selectOption({ index: 1 });
    await dialog.getByRole("button", { name: "Add workout" }).click();
    await expect(page.getByLabel("Weight, set 3")).toHaveValue("70");
    await expect(page.getByRole("region", { name: "Workouts" }).getByRole("link")).toHaveCount(6);
  });

  test("exercises have their history, and can be renamed", async ({ page }) => {
    await page.getByRole("link", { name: "Exercises" }).click();
    await expect(page.getByText(/5 workouts since .* Best set 70\s×\s5/)).toBeVisible();
    const chart = page.getByRole("img", { name: /^Top set per workout, from 50 kg to 70 kg/ });
    await expect(chart.locator("path")).toBeVisible();
    await chart.focus();
    await chart.press("ArrowLeft");
    await expect(page.locator(".tip")).toContainText("70 × 5");
    await page.getByRole("button", { name: "Volume" }).click();
    await expect(page.getByRole("img", { name: /^Volume per workout/ })).toBeVisible();

    await page.getByRole("button", { name: "Rename or merge" }).click();
    await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Back squat");
    await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
    await expect(page.getByRole("heading", { name: "Back squat" })).toBeVisible();
    await expect(page).toHaveURL(/ex-back-squat$/);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("heading", { name: "Squat", exact: true })).toBeVisible();
  });
});

test("a phone goes from the overview to an exercise and back to where it was", async ({ page }) => {
  await importFile(page, { app: "workout", version: 1, records: backup(30) });
  await expect(page.getByText("Imported 121 records")).toBeVisible();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  const list = page.getByRole("region", { name: "Workouts" });
  const row = list.getByRole("link").nth(20);
  await row.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => document.querySelector("main")!.scrollTop);
  const before = await scrolled();
  expect(before).toBeGreaterThan(100);
  await row.click();
  await expect(page.getByRole("button", { name: "Delete workout" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect.poll(scrolled).toBe(before);

  await page.getByRole("link", { name: "Overview" }).click();
  await page.getByRole("link", { name: "Squat", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Squat" })).toBeVisible();
  // No question first: it goes at once with its sets and the workouts that had nothing else, and all of it comes back.
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Squat deleted")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nothing logged yet" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("link", { name: "Squat", exact: true }).first().click();
  await expect(page.getByText(/^30 workouts since /)).toBeVisible();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  await expect(list.getByRole("link")).toHaveCount(30);
  await list.getByRole("link").first().click();
  await expect(page.getByText("3 sets")).toBeVisible();
});

test("on a phone, a deleted workout's Undo stays when the way back is slow", async ({ page }) => {
  // The screen of the workout that's gone shows for a moment before the step back lands.
  await page.addInitScript(() => {
    const back = history.back.bind(history);
    history.back = () => void setTimeout(back, 300);
  });
  await importFile(page, { app: "workout", version: 1, records: backup(3) });
  await expect(page.getByText("Imported 13 records")).toBeVisible();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  const rows = page.getByRole("region", { name: "Workouts" }).getByRole("link");
  await rows.first().click();
  await page.getByRole("button", { name: "Delete workout" }).click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByText("Workout deleted")).toBeVisible();
  await expect(page.getByText("That page doesn’t exist")).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(3);
});

test("on a phone, deleting a set or a workout can be undone", async ({ page }) => {
  await importFile(page, { app: "workout", version: 1, records: backup(3) });
  await expect(page.getByText("Imported 13 records")).toBeVisible();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  const rows = page.getByRole("region", { name: "Workouts" }).getByRole("link");
  await expect(rows).toHaveCount(3);

  await rows.first().click();
  await page.getByRole("button", { name: "Edit set 2: 60 × 5" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Squat, set 2" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Delete set" }).click();
  await expect(page.getByText("Set deleted")).toBeVisible();
  await expect(page.getByText("2 sets")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("3 sets")).toBeVisible();

  // No question first: the workout goes at once, and comes back as it was.
  await page.getByRole("button", { name: "Delete workout" }).click();
  await expect(page.getByText("Workout deleted")).toBeVisible();
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(3);
  await rows.first().click();
  await expect(page.getByText("3 sets")).toBeVisible();
});

test("a phone says which routine an earlier workout was by, and when it started", async ({ page }) => {
  const routine = { id: "routine-legs", type: "routine", name: "Legs", exercises: ["ex-squat"], createdAt: 1, updatedAt: 1 };
  const records = backup(2).map((record, i) => (i === 1 ? { ...record, routineId: routine.id, plan: routine.exercises } : record));
  await importFile(page, { app: "workout", version: 1, records: [...records, routine] });
  await expect(page.getByText("Imported 10 records")).toBeVisible();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  const rows = page.getByRole("region", { name: "Workouts" }).getByRole("link");
  // The one without a routine has only its exercises.
  await expect(rows.first()).toContainText(/[a-z]Squat3 sets · 825 kg · 1 h 00/);
  await expect(rows.last()).toContainText("Legs · Squat3 sets · 750 kg · 1 h 00");
  await rows.last().click();
  await expect(page.getByText(/^Legs · 3 sets$/)).toBeVisible();
  await expect(page.getByLabel("Started")).toHaveValue(/^\d\d:\d\d$/);
  await expect(page.getByLabel("Length")).toHaveValue("60");
});

test("a phone adds a past workout, and changes it", async ({ page }) => {
  await importFile(page, { app: "workout", version: 1, records: backup(2) });
  await expect(page.getByText("Imported 9 records")).toBeVisible();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  await page.getByRole("button", { name: "Add past workout" }).click();
  await page.getByRole("dialog").getByLabel("Length").fill("45");
  await page.getByRole("dialog").getByRole("button", { name: "Add workout" }).click();
  await expect(page.getByText("0 sets")).toBeVisible();

  // An exercise comes with its first set. One that's given up leaves nothing.
  await page.getByRole("button", { name: "Add exercise" }).click();
  await page.getByRole("searchbox").fill("Zercher squat");
  await page.getByRole("button", { name: "Add “Zercher squat”" }).click();
  await page.getByRole("dialog", { name: "Zercher squat, set 1" }).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /^Squat/ }).click();
  const sheet = page.getByRole("dialog", { name: "Squat, set 1" });
  await expect(sheet.getByLabel("kg", { exact: true })).toHaveValue("55");
  await sheet.getByLabel("kg", { exact: true }).fill("57.5");
  await sheet.getByRole("button", { name: "Add set" }).click();
  await expect(page.getByRole("button", { name: "Edit set 1: 57.5 × 5" })).toBeVisible();
  // Another one is like the last.
  await page.getByRole("button", { name: "Add a set of Squat" }).click();
  await page.getByRole("dialog", { name: "Squat, set 2" }).getByRole("button", { name: "Add set" }).click();
  await expect(page.getByRole("button", { name: "Edit set 2: 57.5 × 5" })).toBeVisible();

  await page.getByLabel("Length").fill("90");
  await page.getByLabel("Length").press("Enter");
  await expect(page.getByText("Workout time changed")).toBeVisible();
  const before = await page.getByLabel("Date").inputValue();
  await page.getByLabel("Date").fill("2020-02-03");
  await page.getByLabel("Date").blur();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Feb 3, 2020/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByLabel("Date")).toHaveValue(before);

  // Back leads to the list, past the exercises that were chosen from.
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("region", { name: "Workouts" }).getByRole("link").filter({ hasText: "2 sets · 575 kg · 1 h 30" })).toHaveCount(1);
  await page.getByRole("link", { name: "Exercises" }).click();
  await expect(page.getByRole("link", { name: /^Squat/ })).toBeVisible();
  await expect(page.getByText("Zercher squat")).toBeHidden();
});

test("a phone shows the workout that's going on as such, with the way back to it", async ({ page }) => {
  await start(page, "Squat");
  await logSet(page, 60, 5);
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("link", { name: "Workouts", exact: true }).click();
  await page.getByRole("region", { name: "Workouts" }).getByRole("link").first().click();
  await expect(page.getByText(/^In progress · .* · 1 set$/)).toBeVisible();
  await page.getByRole("button", { name: "Resume workout" }).click();
  await expect(page.getByRole("button", { name: "Log set 2" })).toBeVisible();
});

test("a phone has the same parts as a wide window, in the same order", async ({ page }) => {
  const parts = ["Overview", "Workouts", "Exercises", "Routines", "Account"];
  const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
  await page.goto("/");
  await expect(links).toHaveText(parts);
  for (const part of parts) {
    await links.filter({ hasText: part }).click();
    await expect(links.filter({ hasText: part })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("[aria-current=page]")).toHaveCount(1);
  }
  // An address from when phones started on another screen than the overview.
  await page.goto("/overview");
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();
  await expect(links.filter({ hasText: "Overview" })).toHaveAttribute("aria-current", "page");
  // There, the account is at the bottom of the sidebar.
  await page.setViewportSize(WIDE.viewport);
  await expect(page.getByRole("complementary").getByRole("link").filter({ hasText: new RegExp(parts.join("|")) })).toHaveText(parts);
});

test("every tab of a phone leads back to the workout that's going on", async ({ page }) => {
  await start(page, "Squat");
  await page.getByRole("link", { name: "Back" }).click();
  for (const tab of ["Overview", "Workouts", "Exercises", "Routines", "Account"]) {
    await page.getByRole("link", { name: tab, exact: true }).click();
    await page.getByRole("button", { name: "Resume workout" }).click();
    await expect(page.getByRole("button", { name: "Log set 1" })).toBeVisible();
    await page.getByRole("link", { name: "Back" }).click();
  }
  await page.getByRole("link", { name: "Overview" }).click();
  await page.getByRole("button", { name: "Discard workout" }).click();
  await page.getByRole("link", { name: "Routines" }).click();
  await expect(page.getByRole("button", { name: "New routine" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume workout" })).toBeHidden();
});

test("addresses of the app before this one still work", async ({ page }) => {
  await page.goto("/#/exercises");
  await expect(page.getByRole("heading", { name: "Exercises" })).toBeVisible();
  await expect(page).toHaveURL(/\/exercises$/);
  await page.goto("/session/gone");
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();
});
