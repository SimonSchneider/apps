import { expect, test, type Locator, type Page } from "@playwright/test";
import { goOffline, heatPump, signIn, synced, unique } from "./helpers.ts";

const pdf = new URL("./files/heat-pump.pdf", import.meta.url).pathname;
const pages = (page: Page) => page.locator(".pages li");
const where = (page: Page) => page.locator(".page-number");

/** Whether something is drawn on a page: some of it isn't white. */
const drawn = (canvas: Locator) =>
  canvas.evaluate((el: HTMLCanvasElement) => {
    const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
    return el.width > 300 && data.some((value, i) => i % 4 < 3 && value < 128);
  });

async function addManual(page: Page): Promise<void> {
  await page.getByLabel("Add a PDF").setInputFiles(pdf);
  await expect(page.getByRole("link", { name: /^heat-pump/ })).toBeVisible();
}

test("a manual is a PDF of a thing, which is read in the app", async ({ page }) => {
  const thing = await heatPump(page);
  await expect(page.getByText("Manuals, drawings and other papers")).toBeVisible();
  // Only PDFs, whatever a file is called.
  await page.getByLabel("Add a PDF").setInputFiles({ name: "manual.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>not one</html>") });
  await expect(page.locator(".toast")).toHaveText("That isn’t a PDF.");
  await addManual(page);

  await page.getByRole("link", { name: /^heat-pump/ }).click();
  await expect(page.getByRole("heading", { name: "heat-pump", level: 1 })).toBeVisible();
  await expect(pages(page)).toHaveCount(3);
  await expect(where(page)).toHaveText("Page 1 of 3");
  await expect.poll(() => drawn(pages(page).first().locator("canvas"))).toBe(true);
  // Where someone is follows the pages.
  await pages(page).nth(2).scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 5000);
  await expect(where(page)).toHaveText("Page 3 of 3");
  await expect.poll(() => drawn(pages(page).nth(2).locator("canvas"))).toBe(true);

  // It gets a name of its own, and a copy can be saved to open elsewhere.
  await page.getByRole("button", { name: "Edit the manual" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Installation and care");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Installation and care", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Edit the manual" }).click();
  const saving = page.waitForEvent("download");
  await sheet.getByRole("link", { name: "Save a copy" }).click();
  expect((await saving).suggestedFilename()).toBe("Installation and care.pdf");

  // Deleted, it's gone from the thing, and comes back with undo.
  await sheet.getByRole("button", { name: "Delete the manual" }).click();
  await expect(page).toHaveURL(thing);
  await expect(page.getByRole("link", { name: /^Installation and care/ })).toBeHidden();
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: /^Installation and care/ })).toBeVisible();
  // It isn't among the photos.
  await expect(page.locator(".photos li")).toHaveCount(0);
});

test("a manual reaches the others' devices, and opens there without a connection", async ({ browser }) => {
  const name = unique("Anna");
  const anna = await signIn(browser, name);
  const thing = await heatPump(anna);
  await addManual(anna);
  await synced(anna);
  await anna.goto("/account");
  await expect(anna.getByRole("listitem").filter({ hasText: "Photos and manuals" })).toContainText("All on this device");

  // Another device of hers fetches it before anyone opens it, with what reads it.
  const phone = await signIn(browser, name);
  await phone.goto("/account");
  await expect(phone.getByRole("listitem").filter({ hasText: "Photos and manuals" })).toContainText("All on this device");
  await phone.goto(thing);
  await expect(phone.getByRole("link", { name: /^heat-pump/ })).toBeVisible();
  await goOffline(phone);
  await phone.getByRole("link", { name: /^heat-pump/ }).click();
  await expect(pages(phone)).toHaveCount(3);
  await expect.poll(() => drawn(pages(phone).first().locator("canvas"))).toBe(true);
});

test("a guide links to a manual, which opens from it", async ({ page }) => {
  await heatPump(page);
  await addManual(page);
  await page.getByRole("button", { name: "New guide" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Descaling");
  await page.getByRole("button", { name: "Create guide" }).click();
  await page.getByRole("button", { name: "Edit the text" }).click();
  const field = page.getByLabel("The guide’s text");
  await field.pressSequentially("The steps are in ");
  await page.getByRole("button", { name: "Link to something on the property" }).click();
  const sheet = page.getByRole("dialog", { name: "Link to" });
  await sheet.getByLabel("Search").fill("heat-");
  await expect(sheet.locator(".rows button")).toHaveText(["heat-pump"]);
  await sheet.getByRole("button", { name: "heat-pump" }).click();
  await expect(field).toHaveValue(/in \[heat-pump\]\(file:[0-9a-f-]{36}\)$/);
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await page.locator(".text").getByRole("link", { name: "heat-pump" }).click();
  await expect(page.getByRole("heading", { name: "heat-pump", level: 1 })).toBeVisible();
  await expect(pages(page)).toHaveCount(3);
  // Deleting it leads up to the thing that it's for. In the guide, a link to one that's gone is only its words.
  await page.getByRole("button", { name: "Edit the manual" }).click();
  await page.getByRole("button", { name: "Delete the manual" }).click();
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: /^Descaling/ }).click();
  await expect(page.getByRole("heading", { name: "Descaling", level: 1 })).toBeVisible();
  await expect(page.locator(".text")).toHaveText("The steps are in heat-pump");
  await expect(page.locator(".text").getByRole("link")).toHaveCount(0);
});

for (const width of [320, 412]) {
  test(`a manual fits a phone that's ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const tooWide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await heatPump(page);
    await addManual(page);
    expect(await tooWide(), "the thing").toBe(0);
    await page.getByRole("link", { name: /^heat-pump/ }).click();
    await expect(pages(page)).toHaveCount(3);
    await expect.poll(() => drawn(pages(page).first().locator("canvas"))).toBe(true);
    expect(await tooWide(), "the manual").toBe(0);
    await expect(where(page)).toBeInViewport({ ratio: 1 });
  });
}
