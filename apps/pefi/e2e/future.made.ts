// What the browser tests of the Future find on its screens.
import { expect, type Page } from "@playwright/test";

/** The row of an Event or a Special Date in the time line of the Future. */
export const moment = (page: Page, name: string) => page.getByRole("link", { name: new RegExp(`^${name}`) });

/** Opens an Event's page from the Future. */
export async function openEvent(page: Page, name: string): Promise<void> {
  await page.goto("/future");
  await moment(page, name).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** A kind of entries on an Event's page, such as Transfers. */
export const group = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
