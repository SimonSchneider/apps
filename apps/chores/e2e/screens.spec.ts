// Phones, down to the smallest, with names as long as people make them: no
// screen is wider than the window, and what matters on it can be read.
import { expect, test, type Page } from "@playwright/test";
import { add, newList, tick } from "./helpers.ts";

const LIST = "Summer house by the lake, shared with the neighbours";
const CHORE = "Clean behind the washing machine and the tumble dryer in the cellar";
const WORD = "Supercalifragilisticexpialidocious-antidisestablishmentarianism";

/** What reaches past the right edge of the window, which is also what would be cut off. The row of lists scrolls by itself. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const past = [...document.querySelectorAll("header *, main *, dialog *, .toast *")].filter((e) => !e.closest(".lists") && e.getBoundingClientRect().right > width + 1);
    return [document.documentElement.scrollWidth - width, ...past.map((e) => `${e.tagName} ${e.textContent!.slice(0, 40)}`)];
  });

for (const width of [320, 360, 412]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 700 } });

    test("no screen is wider than the window, with long names", async ({ page }) => {
      // The first days of a year, when a day before yesterday has its year.
      await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
      for (const name of ["Allotment", "Cellar", "Garage", "Home"]) await newList(page, name);
      const list = await newList(page, LIST);
      expect(await tooWide(page), "an empty list").toEqual([0]);
      for (const name of [CHORE, WORD, "Bins"]) await add(page, name);
      expect(await tooWide(page), "a list").toEqual([0]);

      // The open list is in view in the row of lists, and so is the way to a new one.
      await expect(page.getByRole("link", { name: LIST })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("button", { name: "New list" })).toBeInViewport({ ratio: 1 });

      // The message after a tap, with its Undo.
      await tick(page, WORD).click();
      await expect(page.locator(".toast")).toBeVisible();
      expect(await tooWide(page), "a message").toEqual([0]);
      await expect(page.locator(".toast").getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
      await page.locator(".toast").getByRole("button", { name: "Undo" }).click();

      await page.goto("/");
      await expect(page.getByRole("heading", { name: "All chores" })).toBeVisible();
      expect(await tooWide(page), "all chores").toEqual([0]);
      await page.getByRole("link", { name: "New chore" }).click();
      await expect(page.getByLabel("List")).toBeVisible();
      expect(await tooWide(page), "a new chore").toEqual([0]);

      // A chore's own screen has all of its name, and every button.
      await page.goto(list);
      await page.getByRole("link", { name: new RegExp(`^${CHORE}`) }).click();
      const title = page.getByRole("heading", { name: CHORE });
      await expect(title).toBeVisible();
      expect(await title.evaluate((h) => h.scrollHeight <= h.clientHeight + 1 && h.scrollWidth <= h.clientWidth + 1)).toBe(true);
      expect(await tooWide(page), "a chore").toEqual([0]);
      for (const name of ["Done", "Done earlier…", "Move…"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });

      const sheet = page.getByRole("dialog");
      await page.getByRole("button", { name: "Done earlier…" }).click();
      await expect(sheet.getByRole("button", { name: /^Wednesday/ })).toBeVisible();
      expect(await tooWide(page), "when it was done").toEqual([0]);
      await sheet.getByRole("button", { name: "Close" }).click();
      await page.getByRole("button", { name: "Move…" }).click();
      await expect(sheet.getByRole("button", { name: /^Tomorrow/ })).toBeVisible();
      expect(await tooWide(page), "moving it").toEqual([0]);
      await sheet.getByRole("button", { name: /^Monday/ }).click();
      await expect(sheet).toBeHidden();
      expect(await tooWide(page), "a moved chore").toEqual([0]);

      for (const choice of ["On certain days", "Every month", "Every year", "Once"]) {
        await page.getByText(choice, { exact: true }).click();
        expect(await tooWide(page), choice).toEqual([0]);
      }

      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByRole("link", { name: /^History/ }).click();
      await expect(page.getByText(`${CHORE}: done 1 time.`)).toBeVisible();
      expect(await tooWide(page), "a chore's history").toEqual([0]);

      await page.goto(`${list}/history`);
      await expect(page.getByRole("link", { name: CHORE })).toBeVisible();
      expect(await tooWide(page), "history").toEqual([0]);
      await page.goto(`${list}/settings`);
      await expect(page.getByLabel("Name of the list")).toHaveValue(LIST);
      expect(await tooWide(page), "list settings").toEqual([0]);
      await page.getByRole("button", { name: "Delete the list" }).click();
      await expect(sheet).toBeVisible();
      expect(await tooWide(page), "deleting a list").toEqual([0]);
      await page.goto("/import");
      await expect(page.getByRole("heading", { name: "Import" })).toBeVisible();
      expect(await tooWide(page), "import").toEqual([0]);
      await page.goto("/account");
      await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
      expect(await tooWide(page), "account").toEqual([0]);
    });
  });
}
