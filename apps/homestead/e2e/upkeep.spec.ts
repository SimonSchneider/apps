import { expect, test, type Page } from "@playwright/test";
import { addPhotos, goOffline, heatPump, newPlace, newProperty, newThing, signIn, synced, unique } from "./helpers.ts";

const sheet = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const undo = (page: Page) => page.locator(".toast").getByRole("button", { name: "Undo" }).click();

/** A day from now, as an input has it, in the browser's own time. */
const dayFrom = (page: Page, days: number) =>
  page.evaluate((days) => {
    const day = new Date();
    day.setDate(day.getDate() + days);
    return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0")].join("-");
  }, days);

/** Makes a task from the screen that's open. */
async function newTask(page: Page, name: string, every: number, unit: string, first = ""): Promise<void> {
  await page.getByRole("button", { name: "New task" }).click();
  await sheet(page).getByLabel("Name").fill(name);
  await sheet(page).getByRole("textbox", { name: "Time between" }).fill(String(every));
  await sheet(page).getByLabel("Days, weeks, months or years").selectOption({ label: unit });
  if (first) await sheet(page).getByLabel("First time").fill(first);
  await sheet(page).getByRole("button", { name: "Create task" }).click();
  await expect(row(page, name)).toBeVisible();
}

test("a task on a thing is ticked off, comes back, and is in the log with its cost and photos", async ({ page }) => {
  const thing = await heatPump(page);
  const property = thing.replace(/\/things.*/, "");
  await newTask(page, "Clean the air filter", 3, "months", await dayFrom(page, -12));
  await expect(row(page, "Clean the air filter")).toContainText("Every 3 months · 12 days late");
  await page.goto(property);
  await page.getByRole("link", { name: /^Upkeep 1 late/ }).click();
  await expect(page.getByRole("heading", { name: "Late" })).toBeVisible();
  await expect(row(page, "Clean the air filter")).toContainText("Heat pump · every 3 months");

  await page.getByRole("button", { name: "Done: Clean the air filter" }).click();
  await expect(page.getByRole("status")).toContainText("Clean the air filter: done, next");
  await expect(page.getByRole("heading", { name: "Late" })).toBeHidden();
  await undo(page);
  await expect(page.getByRole("heading", { name: "Late" })).toBeVisible();
  await page.getByRole("button", { name: "Done: Clean the air filter" }).click();
  await expect(page.getByRole("heading", { name: "Coming" })).toBeVisible();

  // What was done today opens, to say more about it.
  await page.locator(".entry").click();
  await page.getByRole("button", { name: "Edit what was done" }).click();
  await sheet(page).getByLabel("Who did it").fill("Anna");
  await sheet(page).getByLabel("Cost in SEK").fill("about 200");
  await expect(sheet(page).getByText("Write an amount")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet(page).getByLabel("Cost in SEK").fill("1 249,50");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "1,249.50" })).toBeVisible();
  await expect(sheet(page)).toBeHidden();
  await addPhotos(page, "icon-192.png");
  await page.getByLabel("Notes").fill("It was black");
  await page.getByLabel("Notes").blur();
  await page.goto(thing);
  const line = page.getByRole("link", { name: /Anna/ });
  await expect(line).toContainText("1,249.50");
  await expect(line.getByLabel("1 photo")).toBeVisible();

  // Deleting the line means that it wasn't done, and that comes back with undo.
  await line.click();
  await expect(page.getByLabel("Notes")).toHaveValue("It was black");
  await page.getByRole("button", { name: "Edit what was done" }).click();
  await sheet(page).getByRole("button", { name: "Delete from the log" }).click();
  await expect(row(page, "Clean the air filter")).toContainText("12 days late");
  await undo(page);
  await expect(line).toBeVisible();
});

test("a task's own screen moves it, says that it was done earlier, and changes it", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await page.goto(`${property}/upkeep`);
  await expect(page.getByText(/^What comes back/)).toBeVisible();
  await newTask(page, "Empty the ash pan", 2, "weeks");
  await page.getByRole("link", { name: /^Empty the ash pan/ }).click();
  await expect(page.getByText("Every 2 weeks · Due today")).toBeVisible();

  await page.getByRole("button", { name: "Move…" }).click();
  await sheet(page).getByRole("button", { name: "tomorrow" }).click();
  await expect(page.getByText("Every 2 weeks · Due tomorrow · moved from today")).toBeVisible();
  await undo(page);
  await expect(page.getByText("Every 2 weeks · Due today")).toBeVisible();

  await page.getByRole("button", { name: "Done earlier…" }).click();
  await sheet(page).getByLabel("Another day").fill(await dayFrom(page, -13));
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Due tomorrow")).toBeVisible();
  await expect(page.getByRole("heading", { name: "When it was done" })).toBeVisible();

  await page.getByRole("button", { name: "Edit the task" }).click();
  await expect(sheet(page).getByRole("textbox", { name: "Time between" })).toHaveValue("2");
  await expect(sheet(page).getByLabel("First time")).toBeHidden();
  await sheet(page).getByRole("combobox", { name: "When" }).selectOption({ label: "On certain days" });
  await sheet(page).getByLabel("How often").selectOption({ label: "Every week" });
  await expect(sheet(page).getByRole("button", { name: "Save" })).toBeDisabled();
  for (const day of ["Thursday", "Monday"]) await sheet(page).getByRole("button", { name: day }).click();
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Every Monday and Thursday/)).toBeVisible();

  await page.getByRole("button", { name: "Edit the task" }).click();
  await sheet(page).getByLabel("How often").selectOption({ label: "Every year" });
  await sheet(page).getByLabel("Date").fill("2027-10-01");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Every year on 1 October/)).toBeVisible();

  // Done and deleted, it's still in the log.
  await page.getByRole("button", { name: "Edit the task" }).click();
  await sheet(page).getByRole("button", { name: "Delete the task" }).click();
  await expect(row(page, "Empty the ash pan")).toBeHidden();
  await page.getByRole("link", { name: "Log", exact: true }).click();
  await expect(row(page, "Empty the ash pan")).toBeVisible();
});

test("the log is by year and by building, and is as it was left after a look at a line", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Barn", "A building");
  await newThing(page, "Mower");
  await page.goto(property);
  await newPlace(page, "Main house", "A building");
  const log = async (text: string, day: string, cost: string, where: string) => {
    await page.goto(`${property}/log`);
    await page.getByRole("button", { name: "Log something done" }).click();
    await sheet(page).getByLabel("What was done").fill(text);
    await sheet(page).getByLabel("Day").fill(day);
    await sheet(page).getByLabel("Where").selectOption({ label: where });
    await sheet(page).getByLabel("Cost in SEK").fill(cost);
    await sheet(page).getByRole("button", { name: "Add to the log" }).click();
    await expect(page.getByRole("heading", { name: text, level: 1 })).toBeVisible();
  };
  await log("Serviced the mower", "2025-05-02", "450", "Mower");
  await log("Painted the south wall", "2026-07-06", "2340", "Main house");
  await log("Replaced the kitchen tap", "2026-11-12", "1890", "Main house");
  await page.goto(`${property}/log`);
  await expect(page.locator(".year")).toHaveText([/^20262 entries · .*4,230/, /^20251 entry · .*450/]);
  await page.getByRole("button", { name: "Barn" }).click();
  await expect(page.locator(".entry")).toHaveText([/Serviced the mower/]);
  await page.locator(".entry").click();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.locator(".entry")).toHaveText([/Serviced the mower/]);
  // From the tab of what's due, back leads out and not between the two.
  await page.getByRole("link", { name: "Due", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${property}/upkeep$`));

  // Costs are in the currency of the property.
  await page.goto(`${property}/sharing`);
  await page.getByLabel("Currency of costs").selectOption("EUR");
  await page.goto(`${property}/log`);
  await expect(page.locator(".year").first()).toContainText("€4,230");
});

test("deleting a thing takes its tasks along and leaves the log", async ({ page }) => {
  const thing = await heatPump(page);
  const property = thing.replace(/\/things.*/, "");
  await newTask(page, "Clean the air filter", 3, "months");
  await page.getByRole("button", { name: "Done: Clean the air filter" }).click();
  await page.getByRole("button", { name: "Edit the thing" }).click();
  await sheet(page).getByRole("button", { name: "Delete the thing" }).click();
  await expect(page.getByRole("heading", { name: "Hall", level: 1 })).toBeVisible();
  await undo(page);
  await expect(row(page, "Every 3 months")).toBeVisible();
  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await page.getByRole("button", { name: "Edit the thing" }).click();
  await sheet(page).getByRole("button", { name: "Delete the thing" }).click();
  await page.goto(`${property}/upkeep`);
  await expect(page.getByRole("button", { name: /^Done: / })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Done today" })).toBeVisible();
});

test("two people who tick the same task offline did it once, and one who can only view can't", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  const property = await newProperty(anna, "The cottage");
  await anna.goto(`${property}/upkeep`);
  await newTask(anna, "Sweep the chimney", 1, "years");
  await synced(anna);
  const invited = async (access: string, name: string) => {
    await anna.goto(`${property}/sharing`);
    await anna.getByLabel("Access for the invited").selectOption({ label: access });
    await anna.getByRole("button", { name: "Invite someone" }).click();
    const link = await anna.getByLabel("Invitation link").inputValue();
    const page = await signIn(browser, unique(name), new URL(link).pathname);
    await page.getByRole("button", { name: "Join The cottage" }).click();
    await expect(page).toHaveURL(new RegExp(`${property}$`));
    await page.goto(`${property}/upkeep`);
    return page;
  };
  const viewer = await invited("Can only view", "Carl");
  await expect(viewer.getByRole("button", { name: "Done: Sweep the chimney" })).toBeDisabled();
  await expect(viewer.getByRole("button", { name: "New task" })).toBeHidden();
  const bert = await invited("Can edit", "Bert");
  await anna.goto(`${property}/upkeep`);
  for (const page of [anna, bert]) {
    await expect(row(page, "Sweep the chimney")).toBeVisible();
    await goOffline(page);
    await page.getByRole("button", { name: "Done: Sweep the chimney" }).click();
    await expect(page.getByRole("heading", { name: "Done today" })).toBeVisible();
  }
  for (const page of [anna, bert]) {
    await page.context().setOffline(false);
    await page.evaluate(() => void dispatchEvent(new Event("online")));
    await synced(page);
  }
  await expect(viewer.locator(".entry")).toHaveCount(1);
  await expect(anna.locator(".entry")).toHaveCount(1);
});

test("the year shows what was done and what's to come, and a month of it opens", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await page.goto(`${property}/upkeep`);
  await newTask(page, "Test the smoke alarms", 1, "months");
  const today = await dayFrom(page, 0);
  const next = String(Number(today.slice(0, 4)) + 1);
  const months = page.locator(".months button");
  const current = page.locator('.months [aria-current="date"]');
  await expect(months).toHaveCount(12);
  await expect(current).toHaveAccessibleName(/: 1 to do$/);
  await page.getByRole("button", { name: "Done: Test the smoke alarms" }).click();
  await expect(current).toHaveAccessibleName(/: 1 done$/);

  // Next year has it every month.
  await page.getByRole("button", { name: "The year after" }).click();
  await expect(page.getByRole("heading", { name: next })).toBeVisible();
  await expect(page.getByRole("button", { name: "The year after" })).toBeDisabled();
  await page.getByRole("button", { name: "March: 1 to do" }).click();
  await expect(page.getByRole("heading", { name: "March" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coming" })).toBeHidden();
  await row(page, "Test the smoke alarms").getByRole("link").click();
  await expect(page.getByText("Every month", { exact: false }).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "March: 1 to do" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(page.getByRole("heading", { name: "Coming" })).toBeVisible();

  await page.getByRole("button", { name: "The year before" }).click();
  await current.click();
  await expect(page.locator(".entry")).toContainText("Test the smoke alarms");
});

test("upkeep is in Swedish too", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "sv-SE" })).newPage();
  await page.goto("/properties");
  await page.getByRole("button", { name: "Ny fastighet" }).click();
  await page.getByLabel("Namn").fill("Torpet");
  await page.getByRole("button", { name: "Skapa fastigheten" }).click();
  await page.getByRole("link", { name: /^Skötsel/ }).click();
  for (const [n, unit, said] of [[1, "månader", "Varje månad"], [2, "år", "Vartannat år"], [3, "månader", "Var 3:e månad"], [22, "dagar", "Var 22:a dag"], [11, "dagar", "Var 11:e dag"], [5, "år", "Vart 5:e år"]] as const) {
    await page.getByRole("button", { name: "Ny uppgift" }).click();
    await sheet(page).getByLabel("Namn").fill(`Sota ${n} ${unit}`);
    await sheet(page).getByRole("textbox", { name: "Tid emellan" }).fill(String(n));
    await sheet(page).getByLabel("Dagar, veckor, månader eller år").selectOption({ label: unit });
    await sheet(page).getByRole("button", { name: "Skapa uppgiften" }).click();
    await expect(row(page, `Sota ${n} ${unit}`)).toContainText(`${said} · i dag`);
  }
  await page.getByRole("link", { name: "Logg", exact: true }).click();
  await page.getByRole("button", { name: "Logga något som gjorts" }).click();
  await sheet(page).getByLabel("Vad som gjordes").fill("Bytte köksblandaren");
  await sheet(page).getByLabel("Kostnad i SEK").fill("1890");
  await sheet(page).getByRole("button", { name: "Lägg till i loggen" }).click();
  await expect(page.getByRole("definition").filter({ hasText: /^1\s890\skr$/ })).toBeVisible();
});

for (const width of [320, 412]) {
  test(`upkeep fits a phone that's ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const tooWide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const property = await newProperty(page, "The cottage");
    await page.goto(`${property}/upkeep`);
    const name = "Sweep the chimney and look at the flashing around it from the ladder";
    await newTask(page, name, 18, "months");
    expect(await tooWide(), "what's due").toBe(0);
    await page.getByRole("button", { name: `Done: ${name}` }).click();
    await page.locator(".entry").click();
    await page.getByRole("button", { name: "Edit what was done" }).click();
    await sheet(page).getByLabel("Cost in SEK").fill("1234567.50");
    await sheet(page).getByLabel("Who did it").fill("Bergs Rör och Värme in the village");
    await sheet(page).getByRole("button", { name: "Save" }).click();
    expect(await tooWide(), "a line of the log").toBe(0);
    await page.getByRole("link", { name }).click();
    await expect(page.getByText(/^Every 18 months/)).toBeVisible();
    expect(await tooWide(), "a task").toBe(0);
    await page.goto(`${property}/log`);
    await expect(page.locator(".entry")).toBeVisible();
    expect(await tooWide(), "the log").toBe(0);
  });
}
