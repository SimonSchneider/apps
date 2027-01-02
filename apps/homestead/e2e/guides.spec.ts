import { expect, test, type Page } from "@playwright/test";
import { drawn, goOffline, newPlace, newProperty, newThing, picture, signIn, synced, unique } from "./helpers.ts";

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
  await expect(steps(page).filter({ hasText: text })).toBeVisible();
}

/** The lines that have a box to tick. */
const steps = (page: Page) => page.locator(".text .box");
const tick = (page: Page, n: number) => page.getByRole("button", { name: `Step ${n} is done` });
const field = (page: Page) => page.getByLabel("The guide’s text");

test("a guide can be a list of steps, which are ticked off while doing it", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newGuide(page, "Closing for winter", "Winter");
  await expect(page.getByText("Add the first thing to do")).toBeVisible();
  for (const text of ["Empty the fridge", "Set the heat pump to 8°", "Close the main valve"]) await addStep(page, text);
  await expect(steps(page)).toHaveText(["Empty the fridge", "Set the heat pump to 8°", "Close the main valve"]);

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

  // Moving a step is moving its line, and what's ticked goes with it. Other words aren't ticked.
  await page.getByRole("button", { name: "Edit the text" }).click();
  await expect(field(page)).toHaveValue("- [ ] Empty the fridge\n- [ ] Set the heat pump to 8°\n- [ ] Close the main valve");
  await field(page).fill("- [ ] Close the main valve\n- [ ] Empty the fridge and the freezer\n- [ ] Set the heat pump to 8°");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(steps(page)).toHaveText(["Close the main valve", "Empty the fridge and the freezer", "Set the heat pump to 8°"]);
  await expect(tick(page, 1)).toHaveAttribute("aria-pressed", "false");
  await expect(tick(page, 2)).toHaveAttribute("aria-pressed", "false");
  await expect(tick(page, 3)).toHaveAttribute("aria-pressed", "true");
  await page.goto(property);
  await expect(page.getByRole("link", { name: /^Closing for winter/ })).toContainText("3 steps · Winter");
});

test("a guide is written with headings, lists, links to what's on the property and photos", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Hall");
  await newThing(page, "Heat pump", "Nibe");
  await page.goto(property);
  await newGuide(page, "Closing for winter");
  await page.getByRole("button", { name: "Edit the text" }).click();
  const tool = (name: string) => page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name });

  // The buttons write what's awkward to type, and Enter goes on with a list.
  await field(page).pressSequentially("Water");
  await tool("Heading").click();
  await expect(field(page)).toHaveValue("## Water");
  await expect(field(page)).toBeFocused();
  await field(page).press("Enter");
  await tool("Steps to tick off").click();
  await field(page).pressSequentially("Close the valve");
  await field(page).press("Enter");
  await field(page).pressSequentially("Set the pump to 8");
  await field(page).press("Enter");
  await field(page).press("Enter");
  await field(page).pressSequentially("Do it ");
  await tool("Bold").click();
  await field(page).pressSequentially("before");
  await field(page).press("End");
  await field(page).pressSequentially(" the frost. See ");
  await expect(field(page)).toHaveValue("## Water\n- [ ] Close the valve\n- [ ] Set the pump to 8\nDo it **before** the frost. See ");

  // A link is chosen from what's there, and is called what that is.
  await tool("Link to something on the property").click();
  const sheet = page.getByRole("dialog", { name: "Link to" });
  await expect(sheet.locator(".rows button")).toHaveText(["Hall", "Heat pump"]);
  await sheet.getByLabel("Search").fill("pum");
  await expect(sheet.locator(".rows button")).toHaveText(["Heat pump"]);
  await sheet.getByRole("button", { name: "Heat pump" }).click();
  await expect(field(page)).toHaveValue(/See \[Heat pump\]\(thing:[0-9a-f-]{36}\)$/);
  await expect(field(page)).toBeFocused();
  await field(page).pressSequentially(".");

  // A photo goes on a line of its own, where the cursor is.
  await page.getByLabel("Add a photo").setInputFiles(picture("icon-192.png"));
  await expect(field(page)).toHaveValue(/\.\n!\[\]\(file:[0-9a-f-]{36}\)\n$/);
  await field(page).fill((await field(page).inputValue()).replace("![]", "![The valve]"));
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("heading", { name: "Water", level: 2 })).toBeVisible();
  await expect(steps(page)).toHaveText(["Close the valve", "Set the pump to 8"]);
  await expect(page.locator(".text strong")).toHaveText("before");
  await expect(page.getByText("0 of 2 done")).toBeVisible();
  const photo = page.getByRole("button", { name: "The valve" });
  await expect.poll(() => drawn(photo.locator("img"))).toEqual([true]);
  await photo.click();
  await expect(page.getByRole("dialog", { name: "The valve" }).getByRole("img")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  // The link opens the thing, which lists the guides that mention it.
  await page.locator(".text").getByRole("link", { name: "Heat pump" }).click();
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: /^Closing for winter/ }).click();

  // Cancel leaves it as it was, and leaving the screen another way saves.
  await page.getByRole("button", { name: "Edit the text" }).click();
  await field(page).fill("Nothing");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Water", level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "Edit the text" }).click();
  await field(page).fill("## Water\n- [ ] Close the valve\n\nThat's all.");
  await page.getByRole("link", { name: "Back" }).click();
  // Back on the thing, which the guide doesn't mention any more.
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Closing for winter/ })).toBeHidden();
  await page.goto(property);
  await page.getByRole("link", { name: /^Closing for winter/ }).click();
  await expect(page.getByText("That's all.")).toBeVisible();
  await expect(steps(page)).toHaveText(["Close the valve"]);
  // The photo went with its line.
  await expect(page.getByRole("button", { name: "The valve" })).toBeHidden();
});

test("finishing a guide writes a line in the log, once for each round", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await newGuide(page, "Lighting the stove", "Arriving");
  const guide = page.url();
  for (const text of ["Open the damper", "Light it"]) await addStep(page, text);
  await tick(page, 1).click();
  await expect(page.locator(".entry")).toHaveCount(0);
  await tick(page, 2).click();
  await expect(page.getByRole("status")).toContainText("Lighting the stove: done, and in the log");
  await expect(page.locator(".entry")).toHaveCount(1);

  // Taken back, it can still be written. A tick that's taken away and put back writes no more.
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".entry")).toHaveCount(0);
  await page.getByRole("button", { name: "Write it in the log" }).click();
  await expect(page.getByRole("button", { name: "Write it in the log" })).toBeHidden();
  await tick(page, 2).click();
  await tick(page, 2).click();
  await expect(page.getByText("Everything is done")).toBeVisible();
  await expect(page.locator(".entry")).toHaveCount(1);

  // The line says where it was, and leads back to the guide.
  await page.goto(`${property}/log`);
  await page.locator(".entry").click();
  await expect(page.getByRole("link", { name: "Main house" })).toBeVisible();
  await page.getByRole("definition").getByRole("link", { name: "Lighting the stove" }).click();
  await expect(page).toHaveURL(guide);
});

test("a guide from before guides were texts is its steps, and becomes a text when it's changed", async ({ page }) => {
  await page.goto("/account");
  await page.getByLabel("Open a file").setInputFiles(new URL("../testdata/saved/guides-with-steps.json", import.meta.url).pathname);
  await expect(page.getByRole("heading", { name: "The cottage", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Closing for winter/ })).toContainText("3 steps · Main house · Winter");
  await page.getByRole("link", { name: /^Closing for winter/ }).click();
  await expect(steps(page)).toHaveText(["Close the main valve", "Set the heat pump to 8°Heat pump", "Lock the door.The key goes to the neighbour.Hall"]);
  await expect(page.getByText("2 of 3 done")).toBeVisible();
  await expect(tick(page, 2)).toHaveAttribute("aria-pressed", "false");
  // What a step led to is a link now.
  await expect(page.locator(".text").getByRole("link", { name: "Heat pump" })).toHaveAttribute("href", /\/things\//);
  await tick(page, 2).click();
  await expect(page.getByText("Everything is done")).toBeVisible();
  await page.getByRole("button", { name: "Edit the text" }).click();
  await expect(field(page)).toHaveValue(/^- \[ \] Close the main valve\n- \[ \] Set the heat pump to 8°\n  \[Heat pump\]\(thing:[0-9a-f-]{36}\)\n- \[ \] Lock the door\.\n  The key goes to the neighbour\.\n  \[Hall\]\(place:[0-9a-f-]{36}\)$/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.reload();
  await expect(page.getByText("Everything is done")).toBeVisible();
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
  const guides = page.getByRole("link", { name: /^(Lighting|Closing|Emptying)/ });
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
  await expect(bert.getByRole("button", { name: "Edit the text" })).toBeHidden();
  await expect(bert.getByRole("button", { name: "Start over" })).toBeDisabled();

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
    await page.getByRole("button", { name: "Edit the text" }).click();
    await field(page).fill(`${await field(page).inputValue()}\n  - [ ] Averyveryveryverylongwordwithoutanyspacesinitthatgoesonandonandon\n\n## A heading that is as long as headings get when people write them\nhttps://example.com/a/very/long/address/that/has/no/spaces/in/it/anywhere/at/all`);
    expect(await tooWide(), "writing a guide").toBe(0);
    for (const name of ["Heading", "Bold", "List", "Steps to tick off", "Link to something on the property", "Cancel", "Save"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("Add a photo")).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(steps(page)).toHaveCount(2);
    expect(await tooWide(), "a guide").toBe(0);
    await page.goto(property);
    await page.getByRole("button", { name: "New contact" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Karin Berg of Bergs Rör och Värme in the village");
    await page.getByRole("dialog").getByLabel("Phone").fill("+46 70 123 45 67");
    await page.getByRole("button", { name: "Create contact" }).click();
    expect(await tooWide(), "the property").toBe(0);
    await expect(page.getByRole("link", { name: /^Call Karin/ })).toBeInViewport({ ratio: 1 });
  });
}
