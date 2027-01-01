import { expect, test, type Page } from "@playwright/test";
import { addPeriod, newPlan } from "./helpers.ts";

const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Planens delar" }).getByRole("link", { name });

/** What reaches past the right edge of the window, which is also what would be cut off. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const past = [...document.querySelectorAll("header *, main *")].filter((e) => e.getBoundingClientRect().right > width + 1);
    return [document.documentElement.scrollWidth - width, ...past.map((e) => `${e.tagName} ${e.textContent!.slice(0, 40)}`)];
  });

test("the sheets for a period and a goal open at the bottom of a phone", async ({ page }) => {
  await newPlan(page);
  const sheet = page.getByRole("dialog");
  const bottom = async () => {
    const box = (await sheet.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  await page.getByRole("button", { name: "Lägg till en period" }).click();
  await expect(sheet).toBeVisible();
  expect(await bottom()).toBe(page.viewportSize()!.height);
  await sheet.getByRole("button", { name: "Stäng" }).click();
  await tab(page, "Dagar").click();
  await page.locator("section").filter({ hasText: "Egna mål" }).getByRole("button", { name: "Lägg till" }).click();
  await expect(sheet).toBeVisible();
  expect(await bottom()).toBe(page.viewportSize()!.height);
});

for (const width of [320, 360, 412]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 700 } });

    test("the plan's name can be read in the header", async ({ page }) => {
      await newPlan(page, { name: "Elsa" });
      const title = page.getByRole("heading", { name: "Ledighet med Elsa" });
      await expect(title).toBeVisible();
      // Nothing of it is cut off, on one line or two.
      expect(await title.evaluate((h) => h.scrollHeight <= h.clientHeight + 1 && h.scrollWidth <= h.clientWidth + 1)).toBe(true);
      await expect(page.getByRole("link", { name: "Dela" })).toBeVisible();
      expect(await tooWide(page)).toEqual([0]);
    });

    test("no page is wider than the window, with long names and high salaries", async ({ page }) => {
      await page.goto("/new");
      await page.getByLabel("Namn").first().fill("Alexandra-Josefina och Maximilian");
      await page.getByLabel("Född, eller beräknad födsel").first().fill("2027-03-01");
      const [one, other] = [page.getByRole("group", { name: "Ena föräldern" }), page.getByRole("group", { name: "Andra föräldern" })];
      await one.getByLabel("Namn").fill("Maximiliana-Josefin Lindqvist-Österberg");
      await one.getByLabel("Månadslön").fill("987 654");
      await other.getByLabel("Namn").fill("Bartholomeus");
      await other.getByLabel("Månadslön").fill("123 456");
      await page.getByRole("button", { name: "Skapa planen" }).click();
      await expect(page).toHaveURL(/\/plans\/[^/]+$/);
      await addPeriod(page, "Maximiliana", "2027-03-01", "2028-02-29");
      await addPeriod(page, "Bartholomeus", "2028-03-01", "2028-12-31", 4);
      expect(await tooWide(page)).toEqual([0]);
      for (const name of ["Kalender", "Dagar", "Inkomst", "Familj"]) {
        // The tabs are at the bottom of the window, which they wouldn't be on a page that is too wide.
        await tab(page, name).click();
        await expect(tab(page, name)).toHaveAttribute("aria-current", "page");
        if (name === "Inkomst") await page.getByRole("button", { name: /^mar/ }).first().click();
        expect(await tooWide(page), name).toEqual([0]);
      }
      await expect(page.getByRole("button", { name: "Ta bort Alexandra-Josefina och Maximilian" })).toBeVisible();
      await page.goto("/rules");
      await expect(page.getByRole("row", { name: /Mest per dag/ })).toBeVisible();
      expect(await tooWide(page)).toEqual([0]);
    });
  });
}

test("a new child comes into view, ready for its name", async ({ page }) => {
  const plan = await newPlan(page);
  await page.goto(`${plan}/family`);
  await page.getByRole("button", { name: "Lägg till barn" }).click();
  const name = page.getByRole("region", { name: "Barn 2" }).getByLabel("Namn");
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport({ ratio: 1 });
  // The name it was given is selected, so typing replaces it.
  await page.keyboard.type("Alva");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Alva" })).toBeVisible();
});

test("with two children, every choice in the calendar is on the screen", async ({ page }) => {
  const plan = await newPlan(page);
  await addPeriod(page, "Kim", "2027-02-01", "2027-02-05", 5);
  await page.goto(`${plan}/family`);
  await page.getByRole("button", { name: "Lägg till barn" }).click();
  await page.getByRole("region", { name: "Barn 2" }).getByLabel("Namn").fill("Alva");
  await page.keyboard.press("Enter");
  await tab(page, "Kalender").click();
  for (const choice of ["Semester", "Ledig med Ada", "Ledig med Alva", "Hemma obetalt"]) await expect(page.getByRole("radio", { name: choice })).toBeInViewport({ ratio: 1 });
  expect(await tooWide(page)).toEqual([0]);
  // A letter says whose a day is, or two for names that start alike.
  await expect(page.locator(".legend").getByText("Ad Ada")).toBeVisible();
  await expect(page.locator(".legend").getByText("Al Alva")).toBeVisible();
  await expect(page.getByRole("button", { name: / 1 februari/ })).toContainText("Ad");
  // Vacation has no letter, and its bar is as tall as those that have one.
  await page.getByRole("button", { name: / 6 februari/ }).tap();
  await expect(page.getByRole("button", { name: / 6 februari/ })).toHaveAccessibleName(/Kim: semester/);
  const bar = (day: RegExp) => page.getByRole("button", { name: day }).locator("i").first().evaluate((i) => i.getBoundingClientRect().height);
  expect(await bar(/ 6 februari/)).toBe(await bar(/ 1 februari/));
});

test("the income chart says what its line is, and that a month opens", async ({ page }) => {
  const plan = await newPlan(page);
  await addPeriod(page, "Kim", "2027-01-04", "2027-03-31");
  await page.goto(`${plan}/money`);
  await expect(page.locator(".legend").getByText("Som vanligt")).toBeVisible();
  await expect(page.getByText("Tryck på en månad för att se vad den består av.")).toBeVisible();
  await page.getByRole("button", { name: /^jan/ }).click();
  await expect(page.getByRole("row", { name: /^Dagar med föräldrapenning/ })).toBeVisible();
});

test.describe("in a wide window", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("the calendar's choices stay right under the tabs", async ({ page }) => {
    const plan = await newPlan(page);
    await page.goto(`${plan}/calendar`);
    await expect(page.getByRole("radio", { name: "Semester" })).toBeVisible();
    await page.evaluate(() => scrollTo(0, 600));
    const edges = await page.evaluate(() => [document.querySelector(".tabs")!.getBoundingClientRect().bottom, document.querySelector(".brush")!.getBoundingClientRect().top]);
    expect(edges[0]).toBeGreaterThan(0);
    expect(edges[1]).toBe(edges[0]);
  });

  test("each month has one stop for the Tab key, and the arrow keys lead to the other days", async ({ page }) => {
    const plan = await newPlan(page);
    await page.goto(`${plan}/calendar?year=2030`);
    const at = (name: RegExp | string) => page.getByRole("button", { name });
    await expect(page.getByRole("grid", { name: "Januari 2030" }).getByRole("row")).toHaveCount(5);
    await expect(page.locator(".months [tabindex='0']")).toHaveCount(12);
    await page.getByRole("button", { name: "Nästa år" }).focus();
    await page.keyboard.press("Tab");
    await expect(at(/^tis 1 januari/)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(at(/^fre 1 februari/)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect(at(/^ons 9 januari/)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(at(/^ons 9 januari/)).toHaveAccessibleName(/Kim: semester/);
    await expect(at(/^ons 9 januari/)).toBeFocused();
    await page.keyboard.press("Home");
    await expect(at("Vecka 2 i januari")).toBeFocused();
    await page.keyboard.press("End");
    await expect(at(/^sön 13 januari/)).toBeFocused();
    // Tab leaves the month, and comes back to the day it left.
    await page.keyboard.press("Tab");
    await expect(at(/^fre 1 februari/)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(at(/^sön 13 januari/)).toBeFocused();
    await page.keyboard.press("PageDown");
    await expect(at(/^ons 13 februari/)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(at(/^ons 30 januari/)).toBeFocused();
  });
});
