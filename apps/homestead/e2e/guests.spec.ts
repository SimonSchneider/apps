import { expect, test } from "@playwright/test";
import { addFact, newPlace, newProperty, signIn, synced, unique } from "./helpers.ts";

test("guests open a code, and see what was chosen for them without an account", async ({ browser }) => {
  const anna = await signIn(browser, unique("anna"));
  const property = await newProperty(anna, "The cottage");
  await newPlace(anna, "Hall");
  await addFact(anna, "Fire extinguisher", "By the door");
  await addFact(anna, "Alarm", "4711");
  await anna.goto(property);
  await anna.getByRole("button", { name: "New contact" }).click();
  await anna.getByLabel("Name").fill("Karin Berg");
  await anna.getByLabel("Phone").fill("070-123 45 67");
  await anna.getByRole("button", { name: "Create contact" }).click();

  await anna.getByRole("link", { name: "Sharing and settings" }).click();
  await anna.getByRole("link", { name: "What guests see" }).click();
  await anna.getByRole("button", { name: "Choose what’s good to know" }).click();
  await anna.getByRole("checkbox", { name: /^Fire extinguisher/ }).check();
  await anna.getByRole("button", { name: "Done" }).click();
  await expect(anna.getByText("Fire extinguisher: By the door")).toBeVisible();
  await expect(anna.getByText("Alarm: 4711")).toBeHidden();
  await anna.getByRole("button", { name: "Choose who to call" }).click();
  await anna.getByRole("checkbox", { name: /^Karin Berg/ }).check();
  await anna.getByRole("button", { name: "Done" }).click();
  await synced(anna);
  await anna.getByRole("button", { name: "Create a code" }).click();
  await expect(anna.getByRole("img", { name: "The code" })).toBeVisible();
  const link = await anna.getByRole("textbox", { name: "Guest link" }).inputValue();

  // The paper has the code and what it's for, and nothing else.
  await anna.emulateMedia({ media: "print" });
  await expect(anna.getByRole("heading", { name: "Welcome to The cottage" })).toBeVisible();
  await expect(anna.getByRole("button", { name: "Print the code" })).toBeHidden();
  await expect(anna.getByRole("textbox", { name: "Guest link" })).toBeHidden();
  await anna.emulateMedia({ media: null });

  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest.getByRole("heading", { name: "Welcome to The cottage" })).toBeVisible();
  await expect(guest.getByRole("definition")).toHaveText(["By the door"]);
  await expect(guest.getByRole("link", { name: "Call Karin Berg" })).toHaveAttribute("href", "tel:0701234567");
  // Nothing stays on their phone.
  expect(await context.cookies()).toEqual([]);
  expect(await guest.evaluate(async () => [localStorage.length, (await indexedDB.databases()).length, (await navigator.serviceWorker.getRegistrations()).length])).toEqual([0, 0, 0]);

  await anna.getByRole("button", { name: "Turn it off" }).click();
  await anna.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect(anna.getByRole("button", { name: "Create a code" })).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "This code doesn’t work any more" })).toBeVisible();
});

test("a guest reads it in the language of their phone", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "sv-SE" })).newPage();
  await page.goto("/guest/nope");
  await expect(page.getByRole("heading", { name: "Koden fungerar inte längre" })).toBeVisible();
});

test("without an account there's no code, and guests can be thought of already", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await page.goto(`${property}/guests`);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Write down what’s good to know on a place or a thing first.")).toBeVisible();
});
