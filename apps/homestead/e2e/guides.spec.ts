import { expect, test, type Page } from "@playwright/test";
import { goOffline, newPlace, newProperty, newThing, signIn, synced, unique } from "./helpers.ts";

/** Makes a guide from the screen that's open, and stays on it. */
async function newGuide(page: Page, name: string, occasion = ""): Promise<void> {
  await page.getByRole("button", { name: "New guide" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel("When it’s for").fill(occasion);
  await sheet.getByRole("button", { name: "Create guide" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

async function addStep(page: Page, text: string): Promise<void> {
  await page.getByLabel("Next step").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: text })).toBeVisible();
}

const steps = (page: Page) => page.locator(".steps p");
const tick = (page: Page, n: number) => page.getByRole("button", { name: `Step ${n} is done` });

test("a guide has steps that are ticked off, moved and changed", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await newThing(page, "Heat pump", "Nibe");
  await page.goto(property);
  await newGuide(page, "Closing for winter", "Winter");
  await expect(page.getByText("Write down the first thing to do.")).toBeVisible();
  for (const text of ["Empty the fridge", "Set the heat pump to 8°", "Close the main valve"]) await addStep(page, text);

  // A step leads to the thing that it's about, and changes its place among the others.
  await page.getByRole("button", { name: "Edit step 2" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Leads to").selectOption({ label: "Heat pump" });
  await sheet.getByRole("button", { name: "Move down" }).click();
  await expect(sheet.getByRole("button", { name: "Move down" })).toBeDisabled();
  await sheet.getByLabel("What to do").fill("Set the heat pump to 8 degrees");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(steps(page)).toHaveText(["Empty the fridge", "Close the main valve", "Set the heat pump to 8 degrees"]);
  await page.getByRole("link", { name: "Heat pump" }).click();
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  await page.goBack();

  // Doing it. Nothing moves with the first tick.
  const second = await tick(page, 2).boundingBox();
  await expect(page.getByText("0 of 3 done")).toBeVisible();
  await tick(page, 1).click();
  await expect(tick(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1 of 3 done")).toBeVisible();
  expect(await tick(page, 2).boundingBox()).toEqual(second);
  await tick(page, 2).click();
  await tick(page, 3).click();
  await expect(page.getByText("Everything is done")).toBeVisible();
  await tick(page, 3).click();
  await expect(page.getByText("2 of 3 done")).toBeVisible();

  // It's still so after opening the app again, and starting over can be undone.
  await page.reload();
  await expect(page.getByText("2 of 3 done")).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("0 of 3 done")).toBeVisible();
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("2 of 3 done")).toBeVisible();

  // A deleted step comes back with undo.
  await page.getByRole("button", { name: "Edit step 1" }).click();
  await sheet.getByRole("button", { name: "Delete the step" }).click();
  await expect(steps(page)).toHaveCount(2);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(steps(page)).toHaveCount(3);
});

test("guides are found by what they're for and on what they're about, and a deleted one comes back", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await newGuide(page, "Lighting the stove", "Arriving");
  await addStep(page, "Open the damper");
  // It was made in the place, so it's about it, and leads back there.
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Main house", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Lighting the stove/ })).toContainText("1 step · Arriving");

  await page.goto(property);
  await newGuide(page, "Closing for winter", "winter");
  await page.goto(property);
  await newGuide(page, "Emptying the pipes", "Winter");
  await page.goto(property);
  await expect(page.getByRole("link", { name: /^Lighting the stove/ })).toContainText("1 step · Main house · Arriving");
  const guides = page.getByRole("link", { name: /steps?\b/ });
  await expect(guides).toHaveCount(3);
  // "winter" and "Winter" are one.
  await expect(page.locator(".chips button")).toHaveText(["All", "Arriving", "winter"]);
  await page.getByRole("button", { name: "winter" }).click();
  await expect(guides).toHaveText([/^Closing for winter/, /^Emptying the pipes/]);
  await page.getByRole("button", { name: "All" }).click();
  await expect(guides).toHaveCount(3);

  await page.getByRole("link", { name: /^Lighting the stove/ }).click();
  await page.getByRole("button", { name: "Edit the guide" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete the guide" }).click();
  // Back where it was opened from.
  await expect(page.getByRole("heading", { name: "The cottage", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Lighting the stove/ })).toBeHidden();
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await page.getByRole("link", { name: /^Lighting the stove/ }).click();
  await expect(steps(page)).toHaveText(["Open the damper"]);
});

test("contacts are who to call, for the property or for one thing", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await newThing(page, "Heat pump");
  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await page.getByRole("button", { name: "New contact" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Karin Berg");
  await sheet.getByLabel("What for").fill("Plumber");
  await sheet.getByLabel("Phone").fill("070-123 45 67");
  await sheet.getByLabel("Email").fill("karin@example.com");
  await expect(sheet.getByLabel("Looks after")).toHaveValue(/./);
  await sheet.getByRole("button", { name: "Create contact" }).click();
  // On the thing, and among all of the property's.
  await expect(page.getByRole("link", { name: "Call Karin Berg" })).toHaveAttribute("href", "tel:0701234567");
  await page.goto(property);
  await expect(page.getByRole("link", { name: /^Karin Berg/ })).toContainText("Plumber · 070-123 45 67");
  await page.getByRole("link", { name: /^Karin Berg/ }).click();
  await expect(page.getByRole("link", { name: "Call Karin Berg" })).toHaveAttribute("href", "tel:0701234567");
  await expect(page.getByRole("link", { name: "karin@example.com" })).toHaveAttribute("href", "mailto:karin@example.com");
  await expect(page.getByRole("link", { name: "Heat pump" })).toBeVisible();
  await page.getByLabel("Notes").fill("Installed the pump in 2021");
  await page.getByLabel("Notes").blur();

  await page.getByRole("button", { name: "Edit the contact" }).click();
  await sheet.getByLabel("Phone").fill("+46 70 123 45 67");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "Call Karin Berg" })).toHaveAttribute("href", "tel:+46701234567");
  await page.reload();
  await expect(page.getByLabel("Notes")).toHaveValue("Installed the pump in 2021");

  await page.getByRole("button", { name: "Edit the contact" }).click();
  await sheet.getByRole("button", { name: "Delete the contact" }).click();
  await expect(page.getByRole("link", { name: /^Karin Berg/ })).toBeHidden();
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: /^Karin Berg/ })).toBeVisible();
});

test("two people doing a guide see each other's ticks, and one who can only view can't tick", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  const property = await newProperty(anna, "The cottage");
  await newGuide(anna, "Closing for winter");
  for (const text of ["Empty the fridge", "Close the main valve"]) await addStep(anna, text);
  const guide = new URL(anna.url()).pathname;
  await synced(anna);
  await anna.goto(`${property}/sharing`);
  await anna.getByLabel("Access for the invited").selectOption({ label: "Can only view" });
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();

  const bert = await signIn(browser, unique("Bert"), new URL(link).pathname);
  await bert.getByRole("button", { name: "Join The cottage" }).click();
  await expect(bert).toHaveURL(new RegExp(`${property}$`));
  await bert.goto(guide);
  await expect(steps(bert)).toHaveText(["Empty the fridge", "Close the main valve"]);
  await expect(tick(bert, 1)).toBeDisabled();
  await expect(bert.getByLabel("Next step")).toBeHidden();

  await anna.goto(guide);
  await tick(anna, 2).click();
  await expect(tick(bert, 2)).toHaveAttribute("aria-pressed", "true");
  await expect(bert.getByText("1 of 2 done")).toBeVisible();

  // Offline, ticks wait on the device.
  await goOffline(anna);
  await tick(anna, 1).click();
  await expect(anna.getByText("Everything is done")).toBeVisible();
  await anna.context().setOffline(false);
  await anna.evaluate(() => void dispatchEvent(new Event("online")));
  await synced(anna);
  await expect(bert.getByText("Everything is done")).toBeVisible();
});

for (const width of [320, 412]) {
  test(`guides and contacts fit a phone that's ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const tooWide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const property = await newProperty(page, "The cottage");
    await newGuide(page, "Closing the house for the winter and emptying every pipe", "Before the first frost");
    await addStep(page, "Take the ash out of the stove and close the damper, then open every tap and the drain cock in the cellar");
    expect(await tooWide(), "a guide").toBe(0);
    await page.getByRole("button", { name: "Edit step 1" }).click();
    expect(await tooWide(), "a step").toBe(0);
    for (const name of ["Move up", "Move down", "Save", "Delete the step"]) await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Close" }).click();
    await page.goto(property);
    await page.getByRole("button", { name: "New contact" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Karin Berg of Bergs Rör och Värme in the village");
    await page.getByRole("dialog").getByLabel("Phone").fill("+46 70 123 45 67");
    await page.getByRole("button", { name: "Create contact" }).click();
    expect(await tooWide(), "the property").toBe(0);
    await expect(page.getByRole("link", { name: /^Call Karin/ })).toBeInViewport({ ratio: 1 });
  });
}
