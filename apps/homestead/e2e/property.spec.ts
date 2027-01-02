import { expect, test } from "@playwright/test";
import { addFact, goOffline, leavesAccount, newPlace, newProperty, newThing, reachesAccount, signIn, synced, unique } from "./helpers.ts";

test("a property has places, things and what's good to know, without an account", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  const house = await newPlace(page, "Main house");
  const hall = await newPlace(page, "Hall");
  await expect(page.getByText("Main house", { exact: true })).toBeVisible(); // where the hall is
  await newThing(page, "Heat pump", "Nibe", "F2040-8");
  await expect(page.getByRole("link", { name: "Heat pump Nibe F2040-8" })).toBeVisible();

  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await addFact(page, "Filter", "G4, 250 × 300 mm");
  await page.getByRole("button", { name: "Edit the thing" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Serial number").fill("0123-456");
  await sheet.getByLabel("Bought").fill("2021-06-14");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "14 Jun 2021" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Main house › Hall" })).toBeVisible();
  await page.getByRole("textbox", { name: "Notes" }).fill("Serviced every other year");
  await page.getByRole("textbox", { name: "Notes" }).blur();

  // It's all there when the app opens again, which starts in the property that was open last.
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`${property}$`));
  await expect(page.getByRole("link", { name: "Main house 1 place · 0 things" })).toBeVisible();
  await page.goto(hall);
  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue("Serviced every other year");
  await expect(page.getByRole("definition").filter({ hasText: "0123-456" })).toBeVisible();

  // What's deleted can be had back, with everything in it.
  await page.getByRole("button", { name: "Delete Filter" }).click();
  await expect(page.getByText("G4, 250 × 300 mm")).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("G4, 250 × 300 mm")).toBeVisible();
  await page.goto(house);
  await page.getByRole("button", { name: "Edit the place" }).click();
  await page.getByRole("button", { name: "Delete the place" }).click();
  await expect(page.getByRole("status")).toContainText("Main house is gone, with 1 place and 1 thing in it");
  await expect(page.getByRole("link", { name: /^Main house/ })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("link", { name: "Main house 1 place · 0 things" }).click();
  await page.getByRole("link", { name: "Hall 1 thing" }).click();
  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await expect(page.getByText("G4, 250 × 300 mm")).toBeVisible();
});

test("a thing moves to another place, and one whose place is gone is still found", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Barn");
  await newThing(page, "Mower");
  await page.goto(property);
  await newPlace(page, "Shed");
  await page.goto(property);
  await page.getByRole("link", { name: /^Barn/ }).click();
  await page.getByRole("link", { name: /^Mower/ }).click();
  await page.getByRole("button", { name: "Edit the thing" }).click();
  await page.getByRole("dialog").getByLabel("Where it is").selectOption({ label: "Shed" });
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "Shed", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Mower/ })).toBeVisible();

  // A place can't be put into itself, or into what's in it.
  await newPlace(page, "Loft");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: "Edit the place" }).click();
  await expect(page.getByRole("dialog").getByLabel("Where it is").getByRole("option")).toHaveText(["In no other place", "Barn"]);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  await page.getByRole("link", { name: /^Mower/ }).click();
  await page.getByRole("button", { name: "Edit the thing" }).click();
  await page.getByRole("dialog").getByLabel("Where it is").selectOption({ label: "In no other place" });
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.goto(property);
  await expect(page.getByRole("heading", { name: "Without a place" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Mower/ })).toBeVisible();
});

test("two people share a property, also when one is offline", async ({ browser }) => {
  // The property starts out without an account, and comes along when signing in.
  const context = await browser.newContext();
  const first = await context.newPage();
  const property = await newProperty(first, "The cottage");
  const barn = await newPlace(first, "Barn");
  await synced(first, 2);
  await first.close();
  const anna = await signIn(context, unique("Anna"));
  await synced(anna);
  await anna.goto(`${property}/sharing`);
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();

  const name = unique("Bert");
  const bert = await signIn(browser, name, new URL(link).pathname);
  await bert.getByRole("button", { name: "Join The cottage" }).click();
  await expect(bert).toHaveURL(new RegExp(`${property}$`));
  await bert.getByRole("link", { name: /^Barn/ }).click();

  await anna.goto(barn);
  await goOffline(bert);
  await newThing(bert, "Mower");
  await newThing(anna, "Ladder");
  await synced(anna);
  await bert.context().setOffline(false);
  await expect(anna.getByRole("link", { name: /^Mower/ })).toBeVisible();
  await expect(bert.getByRole("link", { name: /^Ladder/ })).toBeVisible();

  // Someone who may only look has nothing to change with.
  await anna.goto(`${property}/sharing`);
  await anna.getByLabel(`Access for ${name}`).selectOption({ label: "Can only view" });
  await bert.goto(property);
  await expect(bert.getByText("You can view this property, but not change it.")).toBeVisible();
  await expect(bert.getByRole("button", { name: "New place" })).toBeHidden();
  await bert.goto(barn);
  await expect(bert.getByRole("link", { name: /^Mower/ })).toBeVisible();
  await expect(bert.getByRole("button", { name: /New|Edit|Add/ })).toHaveCount(0);

  // Someone who is removed no longer sees the property.
  await anna.getByLabel(`Access for ${name}`).selectOption("remove");
  await anna.getByRole("dialog", { name: `Remove ${name} from The cottage?` }).getByRole("button", { name: "Remove" }).click();
  await expect(bert.getByText("This was deleted, or isn’t shared with you.")).toBeVisible();
});

test("everything can be saved in a file and opened again", async ({ page }) => {
  await newProperty(page, "The cottage");
  await newPlace(page, "Barn");
  await newThing(page, "Mower");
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
  await expect(page.getByRole("status")).toContainText("isn’t a file from Homestead");
  await open.setInputFiles(file);
  await expect(page.getByRole("heading", { name: "The cottage (copy)" })).toBeVisible();
  await page.getByRole("link", { name: /^Barn/ }).click();
  await expect(page.getByRole("link", { name: /^Mower/ })).toBeVisible();
});

test("every screen leads to the account, and back", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  const barn = await newPlace(page, "Barn");
  await newThing(page, "Mower");
  await page.getByRole("link", { name: /^Mower/ }).click();
  const mower = new URL(page.url()).pathname;
  await reachesAccount(page, ["/properties", property, barn, mower, `${property}/sharing`, "/nowhere"]);
});

test("the account has what every app has, and deleting it ends on the start screen", async ({ browser }) => {
  const page = await signIn(browser, unique("Anna"));
  await leavesAccount(page);
  await expect(page.getByRole("button", { name: "New property" })).toBeVisible();
});

for (const width of [320, 412]) {
  test(`no page is wider than a window of ${width} px, with long names`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width, height: 700 } })).newPage();
    const long = "Vedboden-bakom-stora-ladugården ".repeat(3).trim();
    const property = await newProperty(page, long);
    const place = await newPlace(page, long);
    await newPlace(page, `${long} 2`);
    await newThing(page, long, "Husqvarna-Electrolux-Aktiebolag", "Automower-450X-NERA-2026");
    await page.getByRole("link", { name: new RegExp(`^${long} Husq`) }).click();
    await addFact(page, "Knivar-och-reservdelar-artikelnummer", "5938428-02/5938428-03/5938428-04/5938428-05");
    const thing = new URL(page.url()).pathname;
    for (const path of ["/properties", property, place, thing, `${property}/sharing`, "/account"]) {
      await page.goto(path);
      await expect(page.getByRole("banner")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width);
    }
  });
}

test("the start screen stays still when the first sync ends, so that a tap lands where it was aimed", async ({ browser }) => {
  const page = await signIn(browser, unique("Anna"));
  for (const width of [320, 412, 1280]) {
    // The server's answer waits until the test has looked.
    let answer = () => {};
    const looked = new Promise<void>((done) => (answer = done));
    await page.route("**/api/sync", async (route) => {
      await looked;
      await route.continue();
    });
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/properties");
    const button = page.getByRole("button", { name: "New property" });
    await expect(page.getByText("Getting your properties…")).toBeVisible();
    const before = await button.boundingBox();
    answer();
    await expect(page.getByText("Everything about a property in one place")).toBeVisible();
    expect(await button.boundingBox(), `${width} px wide`).toEqual(before);
    await page.unroute("**/api/sync");
  }
});
