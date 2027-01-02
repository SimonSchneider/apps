import { expect, test } from "@playwright/test";
import { addFact, drawn, newPlace, newProperty, picture, signIn, synced, unique } from "./helpers.ts";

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

  // What they report is there for the hosts, until it's taken care of.
  await guest.getByRole("button", { name: "Report a problem" }).click();
  await guest.getByLabel("What’s wrong").fill("The tap in the kitchen drips");
  await guest.getByLabel("Your name, if you like").fill("Elsa");
  await guest.getByRole("button", { name: "Send" }).click();
  await expect(guest.getByRole("status")).toContainText("Thank you!");
  const home = await anna.context().newPage();
  await home.goto(property);
  await expect(home.getByRole("listitem").filter({ hasText: "The tap in the kitchen drips" })).toContainText("Elsa");
  await home.getByRole("button", { name: /^Taken care of/ }).click();
  await expect(home.getByRole("heading", { name: "Reported by guests" })).toBeHidden();
  await home.close();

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

test("guests read a guide with its photos, and tick it off for themselves", async ({ browser }) => {
  const anna = await signIn(browser, unique("anna"));
  const property = await newProperty(anna, "The cottage");
  for (const name of ["Lighting the stove", "Hidden", "Sauna"]) {
    await anna.goto(property);
    await anna.getByRole("button", { name: "New guide" }).click();
    await anna.getByRole("dialog").getByLabel("Name").fill(name);
    if (name !== "Hidden") await anna.getByRole("checkbox", { name: "Guests see it too" }).check();
    await anna.getByRole("button", { name: "Create guide" }).click();
    await expect(anna.getByRole("heading", { name, level: 1 })).toBeVisible();
  }
  const id = async (name: string) => (await anna.getByRole("link", { name: new RegExp(`^${name}`) }).getAttribute("href"))!.split("/").at(-1)!;
  await anna.goto(property);
  const [hidden, sauna] = [await id("Hidden"), await id("Sauna")];
  await anna.getByRole("link", { name: /^Lighting the stove/ }).click();
  await anna.getByRole("button", { name: "Edit the text" }).click();
  const field = anna.getByLabel("The guide’s text");
  await field.fill(`- [ ] Open the damper\n- [ ] Light it\n\nSee [the sauna](guide:${sauna}) and [the secret](guide:${hidden}).\n`);
  await anna.getByLabel("Add a photo").setInputFiles(picture("icon-192.png"));
  await expect(field).toHaveValue(/file:/);
  await field.fill((await field.inputValue()).replace("![]", "![The damper]"));
  await anna.getByRole("button", { name: "Save" }).click();
  await synced(anna);
  await anna.goto(`${property}/guests`);
  await anna.getByRole("button", { name: "Create a code" }).click();
  const link = await anna.getByRole("textbox", { name: "Guest link" }).inputValue();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByRole("link")).toHaveText([/^Lighting the stove/, "Sauna"]);
  await guest.getByRole("link", { name: /^Lighting the stove/ }).click();
  await expect.poll(() => drawn(guest.getByRole("button", { name: "The damper" }).locator("img"))).toEqual([true]);
  await guest.getByRole("button", { name: "Step 1 is done" }).click();
  await guest.reload();
  await expect(guest.getByText("1 of 2 done")).toBeVisible();
  // It's their own round.
  await anna.goto(property);
  await anna.getByRole("link", { name: /^Lighting the stove/ }).click();
  await expect(anna.getByText("0 of 2 done")).toBeVisible();

  // Only what's for guests can be opened.
  await expect(guest.getByText("the secret")).toBeVisible();
  await expect(guest.getByRole("link", { name: "the secret" })).toBeHidden();
  await guest.getByRole("button", { name: "The damper" }).click();
  await expect(guest.getByRole("dialog", { name: "The damper" }).getByRole("img")).toBeVisible();
  await guest.getByRole("button", { name: "Close" }).click();
  await guest.getByRole("link", { name: "the sauna" }).click();
  await expect(guest.getByRole("heading", { name: "Sauna", level: 1 })).toBeVisible();
  // Back leads up to what's for guests, not through the guide that links to this one.
  await guest.getByRole("link", { name: "Back" }).click();
  await expect(guest.getByRole("heading", { name: "Welcome to The cottage" })).toBeVisible();
});
