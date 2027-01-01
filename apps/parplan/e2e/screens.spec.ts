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
});
