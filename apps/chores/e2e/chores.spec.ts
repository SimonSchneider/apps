import { expect, test, type Locator } from "@playwright/test";
import { endSession, logIn, readInvitation } from "platform/e2e/helpers.ts";
import { add, goOffline, group, newList, reachesAccount, signIn, synced, tick, unique } from "./helpers.ts";

test("one tap does a chore, one moves it, and both can be undone", async ({ page }) => {
  await newList(page, "Home");
  await add(page, "Bins");
  await add(page, "Vacuum", "2w4d");
  await expect(group(page, "Today").getByRole("listitem")).toHaveCount(2);
  // On a phone nothing rests on a button, and a screen reader says its name once.
  await expect(tick(page, "Bins")).not.toHaveAttribute("title");

  // It stays in its place for a moment, so that the next tap hits what's there, and says so.
  const place = await tick(page, "Vacuum").boundingBox();
  await tick(page, "Bins").click();
  await expect(group(page, "Today").getByText(/^Done, next /)).toBeVisible();
  await expect(page.locator(".countdown")).toBeVisible();
  expect(await tick(page, "Vacuum").boundingBox()).toEqual(place);
  await expect(group(page, "Today").getByText("Bins")).toBeHidden();
  await expect(group(page, "This week").getByText("Bins")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(group(page, "Today").getByText("Bins")).toBeVisible();

  await page.getByRole("button", { name: "Move Bins to tomorrow" }).click();
  await expect(group(page, "Today").getByText("Moves to tomorrow")).toBeVisible();
  // The message says what happened, and goes when the row's own button undoes it.
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Bins: moved to tomorrow");
  await page.getByRole("button", { name: "Bins moves to tomorrow, undo" }).click();
  await expect(toast).toBeHidden();
  await page.getByRole("button", { name: "Move Bins to tomorrow" }).click();
  await expect(group(page, "Tomorrow").getByText("Bins")).toBeVisible();
  await page.getByRole("button", { name: "Do Bins today" }).click();
  await expect(group(page, "Today").getByText("Bins")).toBeVisible();

  // Tapping it again undoes it too, also later on.
  await tick(page, "Vacuum").click();
  await page.getByRole("button", { name: "Vacuum is done, undo" }).click();
  await expect(tick(page, "Vacuum")).toBeVisible();
  await tick(page, "Vacuum").click();
  await expect(group(page, "This month").locator("summary")).toBeVisible();
  await expect(toast).toContainText("Vacuum: done");
  await group(page, "Done today").locator("summary").click();
  await group(page, "Done today").getByRole("button", { name: "Vacuum is done, undo" }).click();
  await expect(group(page, "Today").getByText("Vacuum")).toBeVisible();
  await expect(toast).toBeHidden();
});

test.describe("with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("the drawings in a row say what they are for", async ({ page }) => {
    await newList(page, "Home");
    await add(page, "Bins");
    await page.getByRole("link", { name: /^Bins/ }).click();
    await page.getByLabel("Link to a page").fill("example.com/bins");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(tick(page, "Bins")).toHaveAttribute("title", "Done: Bins");
    await expect(page.getByRole("button", { name: "Move Bins to tomorrow" })).toHaveAttribute("title", "Move Bins to tomorrow");
    await expect(page.getByRole("link", { name: "Open the link of Bins" })).toHaveAttribute("title", "Open the link of Bins");
  });
});

test("the message after a tap lets taps through to the chore under it, and its Undo still works", async ({ page }) => {
  await newList(page, "Home");
  const names = ["Bins", "Dust", "Fridge", "Mop", "Oven", "Plants", "Sheets", "Stairs", "Vacuum", "Windows"];
  for (const name of names) await add(page, name);
  await tick(page, "Bins").click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Bins: done");
  // The message lies on a row of a list that is longer than the screen.
  const message = (await toast.boundingBox())!;
  const under = async (name: string) => {
    const box = (await tick(page, name).boundingBox())!;
    const middle = box.y + box.height / 2;
    return middle > message.y && middle < message.y + message.height;
  };
  let covered: string | undefined;
  for (const name of names.slice(1)) if (await under(name)) covered = name;
  expect(covered).toBeDefined();
  await tick(page, covered!).click({ timeout: 2000 });
  await expect(toast).toContainText(`${covered}: done`);
  await expect(page.getByRole("button", { name: `${covered} is done, undo` })).toBeVisible();

  // Its own button takes taps, and is big enough for a finger.
  const undo = toast.getByRole("button", { name: "Undo" });
  expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await undo.click();
  await expect(toast).toBeHidden();
  await expect(tick(page, covered!)).toBeVisible();
});

test("back leads to where a chore was opened from, as far down as it was", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 500 });
  const list = await newList(page, "Home");
  for (const name of ["Bins", "Dust", "Fridge", "Mop", "Oven", "Plants", "Sheets", "Stairs"]) await add(page, name);
  const row = page.getByRole("link", { name: "Stairs" });
  await row.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => document.scrollingElement!.scrollTop);
  const steps = () => page.evaluate(() => history.length);
  const back = page.getByRole("link", { name: "Back" });
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);
  await row.click();
  await expect(page.getByRole("heading", { name: "Stairs" })).toBeVisible();
  const deepest = await steps();
  await back.click();
  await expect(page).toHaveURL(list);
  await expect.poll(scrolled).toBe(before);
  // It's the same as the phone's own way back, and adds no step.
  expect(await steps()).toBe(deepest);

  // From the history it leads to the history, not to the list above the chore.
  await page.evaluate(() => scrollTo(0, 0));
  await tick(page, "Bins").click();
  await page.getByRole("link", { name: "History" }).click();
  await page.getByRole("link", { name: "Bins" }).click();
  await expect(page.getByRole("heading", { name: "Bins" })).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(`${list}/history`);

  // When the app was opened on a chore, it leads to the list that the chore is in.
  await page.goto(list);
  await page.getByRole("link", { name: "Dust" }).click();
  await expect(page.getByRole("heading", { name: "Dust" })).toBeVisible();
  const opened = await page.context().newPage();
  await opened.goto(page.url());
  await opened.getByRole("link", { name: "Back" }).click();
  await expect(opened).toHaveURL(list);
  await expect(opened.getByRole("heading", { name: "Home" })).toBeVisible();
});

test("a list and the history are as they were left, after a look at a chore or the account", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 500 });
  const list = await newList(page, "Home");
  for (const name of ["Bins", "Dust", "Fridge", "Mop", "Oven", "Plants", "Sheets", "Stairs"]) await add(page, name);
  await add(page, "Gutters", "26w");
  await page.getByRole("button", { name: "Move Bins to tomorrow" }).click();
  await tick(page, "Gutters").click();
  // One group is opened by hand, and one closed.
  const later = group(page, "Later");
  await later.locator("summary").click();
  await expect(group(page, "Tomorrow").getByText("Bins")).toBeVisible();
  await group(page, "Tomorrow").locator("summary").click();
  const row = later.getByRole("link", { name: "Gutters" });
  await row.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => document.scrollingElement!.scrollTop);
  const back = page.getByRole("link", { name: "Back" });
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);
  await row.click();
  await expect(page.getByRole("heading", { name: "Gutters" })).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(list);
  await expect(row).toBeVisible();
  await expect(group(page, "Tomorrow").getByText("Bins")).toBeHidden();
  await expect.poll(scrolled).toBe(before);
  // Opened anew, the list is as every list.
  const anew = await page.context().newPage();
  await anew.goto(list);
  await expect(group(anew, "Tomorrow").getByText("Bins")).toBeVisible();
  await expect(group(anew, "Later").getByRole("link", { name: "Gutters" })).toBeHidden();
  await anew.close();

  // The history is on the month and the day that were chosen.
  await page.getByRole("link", { name: "History" }).click();
  await page.getByRole("button", { name: "Earlier" }).click();
  const month = await page.locator(".month h2").textContent();
  const day = page.locator(".calendar button").filter({ hasText: /^15$/ });
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  await back.click();
  await expect(page.locator(".month h2")).toHaveText(month!);
  await expect(day).toHaveAttribute("aria-pressed", "true");
});

test("holding a button offers other days", async ({ page }) => {
  await newList(page, "Home");
  await add(page, "Bins", "10d");
  await tick(page, "Bins").click({ delay: 700 });
  await page.getByRole("dialog").getByRole("button", { name: /^Yesterday/ }).click();
  await expect(page.getByText("Bins: done yesterday")).toBeVisible();
  await page.getByRole("button", { name: "Do Bins today" }).click({ delay: 700 });
  // On a Saturday, the day in a week is called Saturday and is there once.
  await page.getByRole("dialog").getByRole("button", { name: /^(Saturday|In a week)/ }).last().click();
  await expect(group(page, "This week").getByText("Bins")).toBeVisible();
});

test("lifting the finger after a hold doesn’t press what opened under it", async ({ page, context }) => {
  // A short window, so that the sheet opens under the finger.
  await page.setViewportSize({ width: 412, height: 560 });
  await newList(page, "Home");
  const names = ["Bins", "Dust", "Fridge", "Mop", "Oven", "Plants", "Sheets"];
  for (const name of names) await add(page, name, "10d");
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchEnd", touchPoints: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const sheet = page.getByRole("dialog");
  const toast = page.locator(".toast");
  await expect(toast).toBeHidden({ timeout: 10_000 });
  const move = (name: string) => page.getByRole("button", { name: `Move ${name} to tomorrow` });
  const field = sheet.getByLabel("Another day");

  /** Holds the button of the row that is as far down as something in the sheet, and lifts the finger over that. */
  const holdOver = async (button: (name: string) => Locator, what: (sheet: Locator) => Locator) => {
    // Where it is in the sheet, which a mouse opens as well.
    await button(names[0]!).click({ delay: 700 });
    const target = (await what(sheet).boundingBox())!;
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    // Not on the line between two rows.
    for (const y of [0, 12].map((down) => target.y + target.height / 2 + down)) {
      for (const name of names) {
        const box = (await button(name).boundingBox())!;
        if (y < box.y + 4 || y > box.y + box.height - 4) continue;
        const finger = { x: box.x + box.width / 2, y };
        await touch("touchStart", [finger]);
        await expect(sheet).toBeVisible();
        expect(await what(sheet).evaluate((e, { x, y }) => e.contains(document.elementFromPoint(x, y)), finger)).toBe(true);
        await touch("touchEnd", []);
        // Time for a click to come, if one does.
        await page.waitForTimeout(600);
        return name;
      }
    }
    throw new Error("No row is that far down.");
  };
  const tap = async (button: Locator) => {
    const box = (await button.boundingBox())!;
    await touch("touchStart", [{ x: box.x + 20, y: box.y + 20 }]);
    await touch("touchEnd", []);
  };

  // Over a day: it isn't chosen. The next tap is one.
  let name = await holdOver((name) => tick(page, name), (sheet) => sheet.getByRole("button", { name: /^Today/ }));
  await expect(sheet).toBeVisible();
  await expect(toast).toBeHidden();
  await tap(sheet.getByRole("button", { name: /^Yesterday/ }));
  await expect(toast).toContainText(`${name}: done yesterday`);
  await toast.getByRole("button", { name: "Undo" }).click();

  // Over the field for another day: its keyboard doesn't open.
  await holdOver((name) => tick(page, name), () => field);
  await expect(sheet).toBeVisible();
  await expect(field).not.toBeFocused();
  await page.keyboard.press("Escape");

  // The same for moving it.
  name = await holdOver(move, (sheet) => sheet.getByRole("button", { name: /^In 2 days/ }));
  await expect(sheet).toBeVisible();
  await expect(toast).toBeHidden();
  await tap(sheet.getByRole("button", { name: /^Tomorrow/ }));
  await expect(toast).toContainText(`${name}: moved to tomorrow`);
});

test("a message names a day as the app writes days", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
  await newList(page, "Home");
  await add(page, "Bins", "10d");
  await page.getByRole("link", { name: /^Bins/ }).click();
  await page.getByRole("button", { name: "Done earlier…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /30 Dec/ }).click();
  await expect(page.locator(".toast")).toContainText("Bins: done 30 December 2026");
  await page.getByRole("button", { name: "Move…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Monday/ }).click();
  await expect(page.locator(".toast")).toContainText("Bins: moved to Monday");
});

test("a chore’s own screen says how things stand: moved, late, and done today", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
  await newList(page, "Home");
  await add(page, "Bins");
  await page.getByRole("link", { name: /^Bins/ }).click();
  const lead = page.locator(".lead").first();
  await expect(lead).toHaveText("Every week. Due today.");
  await page.getByRole("button", { name: "Move…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Monday/ }).click();
  await expect(lead).toHaveText("Every week. Moved to Monday, was due today.");

  // Once it is done today, it says so, and the button takes that back instead of doing it again.
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Done", exact: true }).click();
  await expect(lead).toHaveText("Every week. Done today. Due 8 January.");
  await expect(main.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Bins: done");
  await main.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".toast")).toBeHidden();
  await expect(main.getByRole("button", { name: "Done", exact: true })).toBeVisible();
  await expect(lead).toHaveText("Every week. Moved to Monday, was due today.");

  // Days later it is late, as its row in the list says.
  await page.clock.setFixedTime(new Date(2027, 0, 6, 12));
  await page.reload();
  await expect(lead).toHaveText("Every week. Moved to 4 January, was due 1 January, 2 days late.");
  await expect(lead.locator(".late")).toHaveText("2 days late");
});

test("a sheet is called by its title, and gives the keyboard back to what opened it", async ({ page }) => {
  const list = await newList(page, "Home");
  await add(page, "Bins", "10d");
  await page.goto("/");
  const opener = page.getByRole("button", { name: "New list" });
  const sheet = page.getByRole("dialog", { name: "New list" });
  // With its own button, with Escape, and with a tap next to it.
  for (const close of [() => sheet.getByRole("button", { name: "Close" }).click(), () => page.keyboard.press("Escape"), () => page.mouse.click(200, 20)]) {
    await opener.focus();
    await page.keyboard.press("Enter");
    await expect(sheet.getByLabel("Name")).toBeFocused();
    await close();
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
  }
  // Escape and Enter right after each other open it again.
  await page.keyboard.press("Enter");
  await expect(sheet.getByLabel("Name")).toBeFocused();
  await Promise.all([page.keyboard.press("Escape"), page.keyboard.press("Enter")]);
  await expect(sheet.getByLabel("Name")).toBeFocused();

  // After choosing something in it, too.
  await page.goto(list);
  await page.getByRole("link", { name: /^Bins/ }).click();
  const earlier = page.getByRole("button", { name: "Done earlier…" });
  await earlier.focus();
  await page.keyboard.press("Enter");
  const days = page.getByRole("dialog", { name: /^When was/ });
  await expect(days.getByRole("button", { name: /^Today/ })).toBeFocused();
  await days.getByRole("button", { name: /^Yesterday/ }).press("Enter");
  await expect(days).toBeHidden();
  await expect(earlier).toBeFocused();
});

test("an ended session is said on every screen, with a way to sign in that a finger hits", async ({ browser }) => {
  const name = unique("Anna");
  const page = await signIn(browser, name);
  const banner = await endSession(page);
  await page.goto("/");
  await expect(banner).toBeVisible();
  await banner.getByRole("link", { name: "Sign in" }).click();
  await logIn(page, name, { opensAgain: false });
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(banner).toBeHidden();
});

test("certain days, once, and changing a chore", async ({ page }) => {
  const list = await newList(page, "Home");
  await page.getByRole("link", { name: "New chore" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Plants");
  await page.getByLabel("Time between").fill("2x");
  await expect(page.getByRole("button", { name: "Add chore" })).toBeDisabled();
  // What is missing is said, in red once it was there and is gone or wrong.
  await page.getByText("On certain days").click();
  const missing = page.getByText("Choose at least one day");
  await expect(missing).toBeVisible();
  await expect(missing).not.toHaveClass(/error/);
  await page.getByRole("checkbox", { name: "Monday" }).check();
  await expect(missing).toBeHidden();
  await page.getByRole("checkbox", { name: "Monday" }).uncheck();
  await expect(missing).toHaveClass(/error/);
  await expect(page.getByRole("button", { name: "Add chore" })).toBeDisabled();
  await page.getByText("Every month").click();
  await expect(page.getByText("31 is the last day of every month")).toBeVisible();
  await page.getByLabel("Day of the month").fill("32");
  await expect(page.getByText("Type a day from 1 to 31")).toBeVisible();
  await page.getByText("Every week").click();
  await page.getByLabel("Name", { exact: true }).fill("");
  await expect(page.getByText("A chore needs a name")).toBeVisible();
  // The field is then called by what it needs, too.
  await page.getByLabel(/^Name/).fill("Plants");
  await expect(page.getByText("A chore needs a name")).toBeHidden();
  for (const day of ["Monday", "Thursday"]) await page.getByRole("checkbox", { name: day }).check();
  await page.getByRole("button", { name: "Add chore" }).click();
  await page.getByRole("link", { name: /^Plants/ }).click();
  await expect(page.getByText("Every Monday and Thursday.")).toBeVisible();
  await page.getByText("Once", { exact: true }).click();
  await page.getByLabel("Link to a page").fill("example.com/plants");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(new RegExp(`${list}$`));
  await expect(page.getByRole("link", { name: "Open the link of Plants" })).toHaveAttribute("href", "https://example.com/plants");
  await tick(page, "Plants").click();
  await expect(group(page, "Today").getByText("Nothing to do today")).toBeVisible();
  await expect(group(page, "Tomorrow").getByText("Nothing to do tomorrow")).toBeVisible();
  await expect(group(page, "Overdue")).toHaveCount(0);
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await page.getByRole("link", { name: "Plants" }).click();
  await expect(page.getByText("Once. Done today. Finished.")).toBeVisible();
  await page.getByRole("button", { name: "Delete the chore" }).click();
  await expect(page.getByText("Nothing was done")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: "Plants" })).toBeVisible();
});

test("a chore added from all lists starts in the list that it most likely belongs to", async ({ page }) => {
  await newList(page, "Attic");
  await newList(page, "Home");
  await add(page, "Bins");
  await page.goto("/");
  await page.getByRole("link", { name: "New chore" }).click();
  // Not the first in the alphabet, but the one with the most chores.
  const list = page.getByLabel("List");
  await expect(list.locator("option:checked")).toHaveText("Home");
  await list.selectOption({ label: "Attic" });
  await page.getByLabel("Name", { exact: true }).fill("Boxes");
  await page.getByLabel("Time between").fill("1y");
  await page.getByRole("button", { name: "Add chore" }).click();
  await expect(page.getByRole("link", { name: /^Boxes/ })).toContainText("Attic");
  // Then the one that the last chore went to.
  await page.getByRole("link", { name: "New chore" }).click();
  await expect(list.locator("option:checked")).toHaveText("Attic");
});

test("two people share a list, also when one is offline", async ({ browser }) => {
  // The list starts out without an account, and comes along when signing in.
  const context = await browser.newContext();
  const first = await context.newPage();
  const list = await newList(first, "Home");
  await add(first, "Bins");
  await synced(first, 2);
  await first.close();
  const annaName = unique("Anna");
  const anna = await signIn(context, annaName);
  await synced(anna);
  await anna.goto(`${list}/settings`);
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();

  // Whoever follows the link reads what it's for before signing in.
  await readInvitation(browser, link, `${annaName} invited you to the list Home`);
  const name = unique("Bert");
  const bert = await signIn(browser, name, new URL(link).pathname);
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert).toHaveURL(new RegExp(`${list}$`));
  await expect(tick(bert, "Bins")).toBeVisible();
  await readInvitation(browser, link, "This invitation was already used, or has expired.");

  await anna.goto(list);
  await goOffline(bert);
  await add(bert, "Vacuum");
  await tick(bert, "Bins").click();
  await tick(anna, "Bins").click();
  await synced(anna);
  await bert.context().setOffline(false);
  await expect(tick(anna, "Vacuum")).toBeVisible();
  // Both did it on the same day, which is once.
  await anna.getByRole("link", { name: /^Bins/ }).click();
  await anna.getByRole("link", { name: /^History Done 1 time, last today/ }).click();
  await expect(anna.getByText("Done 1 time.")).toBeVisible();
  await anna.getByRole("button", { name: /^Remove / }).click();
  await expect(anna.getByText("Not done yet.")).toBeVisible();
  await anna.getByRole("button", { name: "Undo" }).click();
  await expect(anna.getByRole("button", { name: /^Remove / })).toHaveCount(1);

  // The only owner can't leave, and reads what to do first. Making someone an owner can be taken back, so it happens at once.
  await anna.goto(`${list}/settings`);
  await bert.goto(`${list}/settings`);
  const access = anna.getByLabel(`Access for ${name}`);
  const leave = anna.getByRole("button", { name: "Leave the list" });
  await expect(anna.getByText("You’re the only owner. To leave the list, make someone else an owner first.")).toBeVisible();
  await expect(leave).toBeHidden();
  await expect(bert.getByRole("button", { name: "Leave the list" })).toBeVisible();
  await access.selectOption("owner");
  await expect(bert.getByRole("button", { name: "Invite someone" })).toBeVisible();
  await expect(leave).toBeVisible();
  await access.selectOption("editor");
  await expect(bert.getByRole("button", { name: "Invite someone" })).toBeHidden();
  await expect(leave).toBeHidden();

  // Removing someone can't, so it asks first. Cancel leaves them in, and the menu as it was.
  await access.selectOption("remove");
  const question = anna.getByRole("dialog", { name: `Remove ${name} from Home?` });
  await expect(question).toContainText("They need a new invitation to come back.");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(access).toHaveValue("editor");
  await bert.reload();
  await expect(bert.getByLabel("Name of the list")).toHaveValue("Home");

  // Someone who is removed no longer sees the list.
  await access.selectOption("remove");
  await question.getByRole("button", { name: "Remove" }).click();
  await expect(access).toBeHidden();
  await expect(bert.getByText("The list was deleted, or isn’t shared with you.")).toBeVisible();
});

test("someone who may only view a list is told so, and has no form to fill in", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  const list = await newList(anna, "Cellar");
  await add(anna, "Dehumidifier");
  await synced(anna);
  await anna.goto(`${list}/settings`);
  await anna.getByLabel("Access for the invited").selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  await expect(anna.getByText("Unused invitation (can only view)")).toBeVisible();
  const link = await anna.getByLabel("Invitation link").inputValue();

  const name = unique("Bert");
  const bert = await signIn(browser, name, new URL(link).pathname);
  await bert.getByRole("button", { name: "Join Cellar" }).click();
  const told = bert.getByText("You can view this list, but not change it.");
  await expect(told).toBeVisible();
  await expect(tick(bert, "Dehumidifier")).toBeDisabled();
  await expect(bert.getByRole("link", { name: "New chore" })).toHaveCount(0);
  await bert.getByRole("link", { name: /^Dehumidifier/ }).click();
  await expect(bert.getByText("Every week. Due today.")).toBeVisible();
  await expect(told).toBeVisible();
  await expect(bert.getByRole("link", { name: /^History/ })).toBeVisible();
  await expect(bert.getByRole("heading", { name: "Change it" })).toHaveCount(0);
  await expect(bert.getByRole("button", { name: "Save" })).toHaveCount(0);
  await bert.goto(`${list}/settings`);
  await expect(bert.getByLabel("Name of the list")).toBeDisabled();
  await expect(bert.getByRole("list", { name: "People" }).getByRole("listitem").last()).toHaveText(`${name} (you)Can only view`);

  // Among all lists, the one whose circles don't react is named.
  await newList(bert, "Own");
  await bert.goto("/");
  await expect(tick(bert, "Dehumidifier")).toBeDisabled();
  const among = bert.getByText("You can view Cellar, but not change it.");
  await expect(among).toBeVisible();

  // An invitation that nobody used can be withdrawn.
  await anna.getByRole("button", { name: "Invite someone" }).click();
  await anna.getByRole("button", { name: "Withdraw" }).click();
  await expect(anna.getByText("Unused invitation")).toBeHidden();

  // With the right to edit, the line goes and the form is there.
  await anna.getByLabel(`Access for ${name}`).selectOption("editor");
  await bert.goto(list);
  await expect(tick(bert, "Dehumidifier")).toBeEnabled();
  await expect(told).toBeHidden();
  await bert.getByRole("link", { name: /^Dehumidifier/ }).click();
  await expect(bert.getByRole("heading", { name: "Change it" })).toBeVisible();
  await expect(told).toBeHidden();
  await bert.goto("/");
  await expect(tick(bert, "Dehumidifier")).toBeEnabled();
  await expect(among).toBeHidden();
});

test("after deleting a list, Back doesn’t lead to where it was", async ({ page }) => {
  await newList(page, "Attic");
  await newList(page, "Home");
  await page.getByRole("link", { name: "Settings and sharing of the list" }).click();
  await expect(page.getByRole("heading", { name: "List settings" })).toBeVisible();
  await page.getByRole("button", { name: "Delete the list" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  // The one list that is left.
  await expect(page.getByRole("heading", { name: "Attic" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Attic" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Not here" })).toHaveCount(0);
});

test("a calendar can read a list until its link is turned off", async ({ browser, request }) => {
  const anna = await signIn(browser, unique("Anna"));
  const list = await newList(anna, "Home");
  await add(anna, "Bins");
  await synced(anna);
  await anna.goto(`${list}/settings`);
  await anna.getByRole("button", { name: "Create a calendar link" }).click();
  const link = await anna.getByLabel("Calendar link", { exact: true }).inputValue();
  // The date is written as everywhere in the app, not as the browser would.
  await expect(anna.getByText(`Added ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long" })}, never used`)).toBeVisible();
  const calendar = await request.get(link);
  expect(calendar.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
  expect(await calendar.text()).toContain("SUMMARY:Bins");
  await anna.getByRole("button", { name: /^Turn off the calendar link/ }).click();
  await anna.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect(anna.getByRole("button", { name: "Create a calendar link" })).toBeVisible();
  await expect(anna.getByRole("button", { name: /^Turn off the calendar link/ })).toBeHidden();
  expect((await request.get(link)).status()).toBe(404);
});

test("importing from the old app", async ({ page }) => {
  const today = Math.floor(Date.now() / 86_400_000);
  const chore = { interval: 7, last_completion: today - 7, snoozed_for: 0, created_at: today - 30, chore_list_id: "old-list", created_by: "u", repeats_left: -1, chore_type: "interval", link: null };
  const file = {
    format: "chore-tracker",
    version: 1,
    user: [{ id: "u", display_name: "anna" }],
    chore_list: [{ id: "old-list", name: "Old home" }],
    chore_list_members: [],
    chore: [{ ...chore, id: "a", name: "Bins" }, { ...chore, id: "b", name: "Vacuum", snoozed_for: 1 }],
    chore_event: ["a", "b"].map((id) => ({ id: `e-${id}`, chore_id: id, occurred_at: today - 7, event_type: "complete", created_by: "u" })),
  };
  const choose = (contents: unknown) => page.getByLabel("Choose the file").setInputFiles({ name: "chores-export.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(contents)) });
  await page.goto("/");
  await page.getByRole("link", { name: "Import from the old app" }).click();
  await choose({ app: "workout" });
  // The button is the app's own, and says which file was chosen.
  await expect(page.getByText("chores-export.json")).toBeVisible();
  await expect(page.getByText("This file isn’t an export")).toBeVisible();
  await choose(file);
  await expect(page.getByText("Adds 1 list, 2 chores and 2 times that something was done.")).toBeVisible();
  await page.getByRole("button", { name: "Import" }).click();
  await expect(group(page, "Tomorrow").getByText("Vacuum")).toBeVisible();
  await expect(tick(page, "Bins")).toBeVisible();
  await page.goto("/import");
  await choose(file);
  await expect(page.getByText("Everything in it is here already.")).toBeVisible();
});

test("everything can be saved in a file and opened again", async ({ page }) => {
  await newList(page, "Home");
  await add(page, "Bins");
  await tick(page, "Bins").click();
  await add(page, "Plants");
  await page.goto("/account");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a file" }).click();
  const saved = await saving;
  const file = await saved.path();
  // A download is easy to miss, so the app says what the file is called. Only such files can be chosen.
  await expect(page.getByRole("status")).toHaveText(`Saved as ${saved.suggestedFilename()}`);
  const open = page.getByLabel("Open a file");
  await expect(open).toHaveAttribute("accept", ".json,application/json");
  await open.setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("status")).toContainText("isn’t a file from Chores");
  await open.setInputFiles(file);
  await expect(page.getByRole("heading", { name: "Home (copy)" })).toBeVisible();
  await expect(group(page, "Today").getByText("Plants")).toBeVisible();
  await expect(group(page, "This week").getByText("Bins")).toBeVisible(); // as they were done
});

test("every screen but a form leads to the account, and back", async ({ page }) => {
  const list = await newList(page, "Home");
  await add(page, "Bins");
  await page.getByRole("link", { name: "Bins" }).first().click();
  await expect(page.getByRole("heading", { name: "Bins" })).toBeVisible();
  const chore = new URL(page.url()).pathname;
  await reachesAccount(page, ["/", "/history", "/import", list, `${list}/history`, `${list}/settings`, `${chore}/history`, "/nowhere"], { forms: ["/new", `${list}/new`, chore] });
});
