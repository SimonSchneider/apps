import { expect, test } from "@playwright/test";
import { backup, importFile, logSet, pick, start, synced } from "./helpers.ts";

test("a workout is logged without an account", async ({ page }) => {
  await start(page, "Squat");
  await expect(page.getByText("Rest", { exact: true })).toBeVisible();
  await logSet(page, 60, 5);
  await expect(page.getByRole("button", { name: "Edit set 1: 60 × 5" })).toBeVisible();
  // For a while the rest timer says what was logged, and then it's back.
  await expect(page.getByRole("status")).toHaveText("Logged 60 × 5");
  // The next one is like it, and can be changed with the buttons.
  await page.getByRole("button", { name: "Increase kg" }).click();
  await page.getByRole("button", { name: "Decrease reps" }).click();
  await page.getByRole("button", { name: "Log set 2" }).click();
  await expect(page.getByRole("button", { name: "Edit set 2: 62.5 × 4" })).toBeVisible();

  await page.getByRole("button", { name: "Next exercise" }).click();
  await pick(page, "Farmer walk");
  await logSet(page, 30, 1);
  await expect(page.getByText("Done today")).toBeVisible();

  // It goes on where it was, and is there after the app was closed.
  await synced(page, 7);
  await page.reload();
  await expect(page.getByRole("button", { name: "Exercise: Farmer walk" })).toBeVisible();
  await page.getByRole("button", { name: "‹ Previous Squat" }).click();
  await page.getByRole("button", { name: "Edit set 1: 60 × 5" }).click();
  await page.getByRole("dialog").getByLabel("reps", { exact: true }).fill("6");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Edit set 1: 60 × 6" })).toBeVisible();

  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("3 sets")).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "1 workout this week" })).toBeVisible();
  await page.getByRole("link", { name: "Workouts" }).click();
  await expect(page.getByRole("link", { name: /Squat, Farmer walk/ })).toBeVisible();
});

for (const size of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
]) {
  test.describe(`on a phone of ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test("the Log button stays where it is and in sight, and a slip of the thumb logs nothing", async ({ page }) => {
      await start(page, "Squat");
      const log = page.getByRole("button", { name: /^Log / });
      const sets = page.getByRole("group", { name: "Sets done" }).getByRole("button");
      const before = await log.boundingBox();
      await log.dblclick();
      await expect(sets).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Log set 2" })).toBeVisible();
      for (let n = 2; n <= 7; n++) {
        await page.getByRole("button", { name: "Increase kg" }).click();
        await log.click();
        await expect(sets).toHaveCount(n);
        expect(await log.boundingBox()).toEqual(before);
      }
      expect(before!.y + before!.height).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => scrollY)).toBe(0);
      // The latest is the one in sight, and the first a swipe away.
      await expect(sets.last()).toBeInViewport();
      await expect(sets.first()).not.toBeInViewport();

      // An exercise with a name of several lines changes nothing about it.
      await page.getByRole("button", { name: "Next exercise" }).click();
      await pick(page, "Single-arm dumbbell row with a pause at the top, left side first");
      // Going back also scrolls to where the screen was, a frame after it shows.
      await expect(async () => {
        await page.evaluate(() => scrollTo(0, 0));
        expect(await log.boundingBox()).toEqual(before);
      }).toPass({ timeout: 5000 });
    });
  });
}

test("a logged set and a deleted one can be taken back", async ({ page }) => {
  await start(page, "Squat");
  await logSet(page, 60, 5);
  await logSet(page, 70, 3);
  const sets = page.getByRole("group", { name: "Sets done" }).getByRole("button");
  await expect(page.getByRole("status")).toHaveText("Logged 70 × 3");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(sets).toHaveCount(1);
  // What was dialled in is there to log again.
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("70");
  await expect(page.getByLabel("reps", { exact: true })).toHaveValue("3");
  await page.getByRole("button", { name: "Log set 2" }).click();
  await expect(sets).toHaveCount(2);

  await page.getByRole("button", { name: "Edit set 1: 60 × 5" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Squat, set 1" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Delete set" }).click();
  await expect(page.getByRole("status")).toHaveText("Deleted 60 × 5");
  await expect(sets).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Edit set 1: 60 × 5" })).toBeVisible();
});

test("what the rest timer says waits while a pointer or the keyboard is on it", async ({ page }) => {
  await page.clock.install();
  await start(page, "Squat");
  await logSet(page, 60, 5);
  const said = page.getByRole("status").filter({ hasText: "Logged 60 × 5" });
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(said).toBeVisible();
  await page.clock.fastForward(9_000);
  await undo.hover();
  await page.clock.fastForward(20_000);
  await expect(said).toBeVisible();
  // Let go of, it has its ten seconds again.
  await page.getByRole("button", { name: /^Log / }).hover();
  await page.clock.fastForward(9_000);
  await expect(said).toBeVisible();
  await undo.focus();
  await page.clock.fastForward(20_000);
  await expect(said).toBeVisible();
  await undo.blur();
  await page.clock.fastForward(11_000);
  await expect(said).toBeHidden();
  await expect(page.getByText("Rest", { exact: true })).toBeVisible();
});

test("a workout goes on where it was after the app was closed", async ({ page }) => {
  await start(page, "Squat");
  await logSet(page, 60, 5);
  await page.getByRole("button", { name: "Next exercise" }).click();
  await pick(page, "Farmer walk");
  await page.getByRole("button", { name: "Next exercise" }).click();
  await pick(page, "Plank");
  await page.getByRole("button", { name: "‹ Previous Farmer walk" }).click();
  await page.getByLabel("kg", { exact: true }).fill("32.5");
  await page.getByRole("button", { name: "Increase reps" }).click();
  const reps = await page.getByLabel("reps", { exact: true }).inputValue();
  await page.getByRole("button", { name: "Warm-up", exact: true }).click();
  await synced(page, 6);
  await page.reload();
  // Not at Squat, where the last set was, and with what was dialled in and picked.
  await expect(page.getByRole("button", { name: "Exercise: Farmer walk" })).toBeVisible();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("32.5");
  await expect(page.getByLabel("reps", { exact: true })).toHaveValue(reps);
  await expect(page.getByRole("button", { name: "Warm-up", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "‹ Previous Squat" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next › Plank" })).toBeVisible();

  // Once it's over, nothing of it is kept.
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("1 set", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("workout.open"))).toBeNull();
});

test("a workout is discarded without a question, and comes back as it was", async ({ page }) => {
  await start(page, "Squat");
  await logSet(page, 60, 5);
  await page.getByRole("button", { name: "Next exercise" }).click();
  await pick(page, "Farmer walk");
  await page.getByLabel("kg", { exact: true }).fill("32.5");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: "Discard workout" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Workout discarded")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Resume workout" }).click();
  // At the exercise it was at, with what was dialled in, and the set that was logged.
  await expect(page.getByRole("button", { name: "Exercise: Farmer walk" })).toBeVisible();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("32.5");
  await page.getByRole("button", { name: "‹ Previous Squat" }).click();
  await expect(page.getByRole("button", { name: "Edit set 1: 60 × 5" })).toBeVisible();
});

test("Enter in the search for an exercise takes what was typed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start workout" }).click();
  const search = page.getByRole("searchbox");
  // A name that isn't there is a new exercise.
  await search.fill("Zercher squat");
  await search.press("Enter");
  await expect(page.getByRole("button", { name: "Exercise: Zercher squat" })).toBeVisible();
  // The exercise of that very name, though others have it in theirs.
  await page.getByRole("button", { name: "Next exercise" }).click();
  await search.fill("squat");
  await expect(page.getByRole("button", { name: /^Front Squat/ })).toBeVisible();
  await search.press("Enter");
  await expect(page.getByRole("button", { name: "Exercise: Squat" })).toBeVisible();
  // The only one that's left.
  await page.getByRole("button", { name: /^(Next|Other) exercise$/ }).click();
  await search.fill("thru");
  await search.press("Enter");
  await expect(page.getByRole("button", { name: "Exercise: Hip Thrust" })).toBeVisible();
  // With several left, the keyboard goes and the list is there to choose from.
  await page.getByRole("button", { name: /^(Next|Other) exercise$/ }).click();
  await search.fill("press");
  await search.press("Enter");
  await expect(search).not.toBeFocused();
  await expect(search).toHaveValue("press");
  await expect(page.getByRole("button", { name: /^Leg Press/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add “press”" })).toBeVisible();
});

test("the first list of exercises says what it is", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Common exercises"]);
  await pick(page, "Squat");
  await logSet(page, 60, 5);
  await page.getByRole("button", { name: "Next exercise" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Your exercises", "More"]);
});

test("no weight is bodyweight where it's dialled in too", async ({ page }) => {
  await start(page, "Pull-Up");
  const kg = page.getByLabel("kg", { exact: true });
  await expect(kg).toHaveValue("20");
  await kg.fill("0");
  await kg.press("Enter");
  await expect(kg).toHaveValue("BW");
  // It's a number again to type over, and to count up from.
  await kg.focus();
  await expect(kg).toHaveValue("0");
  await page.getByRole("button", { name: "Increase kg" }).click();
  await expect(kg).toHaveValue("2.5");
  await page.getByRole("button", { name: "Decrease kg" }).click();
  await expect(kg).toHaveValue("BW");
  await page.getByLabel("reps", { exact: true }).fill("6");
  await page.getByRole("button", { name: "Log set 1" }).click();
  await page.getByRole("button", { name: "Edit set 1: BW × 6" }).click();
  await expect(page.getByRole("dialog").getByLabel("kg", { exact: true })).toHaveValue("BW");
});

test("last time's warm-up is marked as one, and as easy to read as the other sets", async ({ page }) => {
  await start(page, "Squat");
  await page.getByRole("button", { name: "Warm-up", exact: true }).click();
  await logSet(page, 40, 5);
  await logSet(page, 60, 5);
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByText("Last time")).toBeVisible();
  const [warm, working] = [page.getByText("40 × 5", { exact: true }), page.getByText("60 × 5", { exact: true })];
  expect(await warm.evaluate((set) => getComputedStyle(set, "::before").content)).toBe('"W"');
  expect(await working.evaluate((set) => getComputedStyle(set, "::before").content)).toBe("none");
  // And not dimmed.
  await expect(warm).toHaveCSS("opacity", "1");
});

test("a routine is made, and leads through a workout", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Routines" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await page.getByLabel("Routine name").fill("Legs");
  await page.getByRole("button", { name: "Add exercises" }).click();
  await page.getByRole("button", { name: /^Squat/ }).click();
  await page.getByRole("button", { name: /^Deadlift/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Move Deadlift up" }).click();
  await expect(page.getByRole("listitem").first()).toContainText("Deadlift");
  // Taking one out can be undone, and it's back in its place.
  await page.getByRole("button", { name: "Remove Deadlift" }).click();
  await expect(page.getByText("Deadlift removed")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["Squat↑↓×"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("listitem")).toHaveText(["Deadlift↑↓×", "Squat↑↓×"]);
  await expect(page.getByLabel("Routine name")).toHaveValue("Legs");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("link", { name: "Overview" }).click();

  await page.getByRole("button", { name: "Start Legs" }).click();
  await expect(page.getByRole("button", { name: "Exercise: Deadlift" })).toBeVisible();
  await logSet(page, 100, 5);
  await page.getByRole("button", { name: "Next › Squat" }).click();
  // Something else instead of what was planned.
  await page.getByRole("button", { name: "Exercise: Squat" }).click();
  await expect(page.getByText("Instead of Squat")).toBeVisible();
  await pick(page, "Leg press");
  await expect(page.getByRole("button", { name: /^Next ›/ })).toBeHidden();
});

test("a message stays as long as it takes to read, and Undo is big enough for a finger", async ({ page }) => {
  await page.clock.install();
  await importFile(page, { app: "something else" });
  const message = page.getByText("That file is not a workout backup");
  await expect(message).toBeVisible();
  // Six seconds for its six words.
  await page.clock.fastForward(3500);
  await expect(message).toBeVisible();
  await page.clock.fastForward(3000);
  await expect(message).toBeHidden();

  await start(page, "Squat");
  await logSet(page, 60, 5);
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: "Discard workout" }).click();
  const undo = page.getByRole("button", { name: "Undo" });
  expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await undo.click();
  await expect(page.getByRole("button", { name: "Resume workout" })).toBeVisible();
});

test("backups come in and go out as files", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  /** A message lies on the buttons until it has been read, which a test needn't wait for. */
  const said = async (text: string) => {
    await expect(page.getByText(text)).toBeVisible();
    await page.clock.fastForward(10_000);
  };
  await importFile(page, { app: "something else" });
  await said("That file is not a workout backup");
  const file = { app: "workout", version: 1, records: backup(3) };
  await importFile(page, file);
  await said("Imported 13 records");
  await importFile(page, file);
  await said("Nothing new in that file");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  const saved = await download;
  await said(`Saved as ${saved.suggestedFilename()}`);
  const stream = await saved.createReadStream();
  const exported = JSON.parse(Buffer.concat(await stream.toArray()).toString());
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  expect({ ...exported, records: exported.records.sort(byId) }).toMatchObject({ ...file, records: (file.records as { id: string }[]).sort(byId) });
});

test("the home screen is there at once, and without a connection", async ({ page, context }) => {
  await importFile(page, { app: "workout", version: 1, records: backup(2) });
  await expect(page.getByText("Imported 9 records")).toBeVisible();
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready)); // waitForFunction wouldn't wait for it
  await page.reload(); // from now on the service worker has the page
  await expect.poll(() => page.evaluate(() => localStorage.getItem("workout.home"))).toContain("55 × 5");
  await context.setOffline(true);
  // Without the app itself, what's there is the saved screen.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const app = document.getElementById("app");
      if (app?.textContent && !("first" in window)) Object.assign(window, { first: { inert: app.inert, text: app.textContent } });
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  const record = page.getByRole("link", { name: /Squat.*55 × 5/ });
  await expect(record).toBeVisible();
  const first = await page.evaluate(() => (window as unknown as { first: { inert: boolean; text: string } }).first);
  expect(first.inert).toBe(true);
  expect(first.text).toContain("55 × 5");
  await record.click(); // it isn't inert anymore
  await expect(page.getByText("3 sets")).toBeVisible();
});
