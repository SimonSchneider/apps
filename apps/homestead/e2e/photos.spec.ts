import { expect, test, type Locator, type Page } from "@playwright/test";
import { goOffline, newPlace, newProperty, newThing, signIn, synced, unique } from "./helpers.ts";

const picture = (name: string) => new URL(`../web/static/${name}`, import.meta.url).pathname;

const thumbnails = (page: Page): Locator => page.locator(".photos button");

/** Whether each photo is really on screen, and not only a box for it. */
const drawn = (images: Locator) => images.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth > 0));

async function addPhotos(page: Page, ...names: string[]): Promise<void> {
  const before = await thumbnails(page).count();
  await page.getByLabel("Add photos").setInputFiles(names.map(picture));
  await expect(thumbnails(page)).toHaveCount(before + names.length);
}

/** A property with a heat pump in the hall, whose screen is open. Returns its address. */
async function heatPump(page: Page): Promise<string> {
  await newProperty(page, "The cottage");
  await newPlace(page, "Hall");
  await newThing(page, "Heat pump");
  await page.getByRole("link", { name: /^Heat pump/ }).click();
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  return new URL(page.url()).pathname;
}

test("a thing has photos, which say what they show, without an account", async ({ page }) => {
  const thing = await heatPump(page);
  await expect(page.getByText(/^The rating plate, where the valve is/)).toBeVisible();
  await addPhotos(page, "icon-192.png", "icon-512.png");
  await expect(page.getByText(/^The rating plate, where the valve is/)).toBeHidden();
  await expect.poll(() => drawn(thumbnails(page).locator("img"))).toEqual([true, true]);

  // One opens large, and is called what people say it shows.
  await page.getByRole("button", { name: "Photo 2" }).click();
  const sheet = page.getByRole("dialog", { name: "Photo" });
  await expect.poll(() => drawn(sheet.locator("img"))).toEqual([true]);
  // Nothing to type in has the keyboard, which would cover the photo on a phone.
  await expect(sheet.getByLabel("What it shows")).not.toBeFocused();
  await sheet.getByLabel("What it shows").fill("The rating plate");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(thumbnails(page).first()).toHaveAccessibleName("Photo 1");
  await expect(thumbnails(page).last()).toHaveAccessibleName("The rating plate");

  // They're there when the app opens again, and what isn't a picture is refused.
  await page.reload();
  await expect.poll(() => drawn(thumbnails(page).locator("img"))).toEqual([true, true]);
  await page.getByLabel("Add photos").setInputFiles(picture("manifest.webmanifest"));
  await expect(page.getByRole("status")).toContainText("That isn’t a picture");
  await expect(thumbnails(page)).toHaveCount(2);

  // A deleted one comes back, and so do those of a thing that was deleted.
  await page.getByRole("button", { name: "The rating plate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete the photo" }).click();
  await expect(thumbnails(page)).toHaveCount(1);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(thumbnails(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Edit the thing" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete the thing" }).click();
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await page.goto(thing);
  await expect.poll(() => drawn(thumbnails(page).locator("img"))).toEqual([true, true]);
});

test("a place has photos too, and they reach someone who can only view, who keeps them for when there's no connection", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  const property = await newProperty(anna, "The cottage");
  const hall = await newPlace(anna, "Hall");
  await addPhotos(anna, "icon-192.png");
  await newThing(anna, "Heat pump");
  await anna.getByRole("link", { name: /^Heat pump/ }).click();
  await addPhotos(anna, "icon-512.png");
  const thing = new URL(anna.url()).pathname;
  await synced(anna);
  await anna.goto("/account");
  await expect(anna.getByRole("listitem").filter({ hasText: "Photos" })).toContainText("All on this device");

  await anna.goto(`${property}/sharing`);
  await anna.getByLabel("Access for the invited").selectOption({ label: "Can only view" });
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();
  const bert = await signIn(browser, unique("Bert"), new URL(link).pathname);
  await bert.getByRole("button", { name: "Join The cottage" }).click();
  await expect(bert).toHaveURL(new RegExp(`${property}$`));

  // He has them before he has opened a screen that shows one.
  await bert.goto("/account");
  await expect(bert.getByRole("listitem").filter({ hasText: "Photos" })).toContainText("All on this device");
  await bert.goto(property);
  await goOffline(bert);
  await bert.goto(thing);
  await expect.poll(() => drawn(thumbnails(bert).locator("img"))).toEqual([true]);
  await expect(bert.getByLabel("Add photos")).toBeHidden();
  await thumbnails(bert).click();
  await expect.poll(() => drawn(bert.getByRole("dialog").locator("img"))).toEqual([true]);
  await expect(bert.getByRole("dialog").getByRole("button", { name: "Delete the photo" })).toBeHidden();
  await bert.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await bert.goto(hall);
  await expect.poll(() => drawn(thumbnails(bert).locator("img"))).toEqual([true]);

  // One that's added while he's away arrives when he's back, without his doing anything.
  await anna.goto(hall);
  await expect(thumbnails(anna)).toHaveCount(1);
  await addPhotos(anna, "icon-180.png");
  await synced(anna);
  await bert.context().setOffline(false);
  await bert.evaluate(() => void dispatchEvent(new Event("online")));
  await expect(thumbnails(bert)).toHaveCount(2);
  await expect.poll(() => drawn(thumbnails(bert).locator("img"))).toEqual([true, true]);
});

test("photos from before signing in become the account's, and signing out takes them off the device", async ({ browser, page }) => {
  const thing = await heatPump(page);
  await addPhotos(page, "icon-192.png");
  const name = unique("Anna");
  await signIn(page.context(), name);
  await synced(page);

  const other = await signIn(browser, name);
  await other.goto(thing);
  await expect.poll(() => drawn(thumbnails(other).locator("img"))).toEqual([true]);

  // Besides those of nobody in particular, which the start screen opens.
  const databases = () => other.evaluate(async () => (await indexedDB.databases()).map((db) => db.name).filter((name) => name?.endsWith("-uploads") && name !== "homestead-local-uploads"));
  expect(await databases()).toHaveLength(1);
  await other.goto("/account");
  await other.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(other.getByText("You’re signed out")).toBeVisible();
  expect(await databases()).toEqual([]);
});
