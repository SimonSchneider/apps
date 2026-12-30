import { expect, test } from "@playwright/test";
import { add, goOffline, newList, signIn, synced, unique } from "./helpers.ts";

test("a list works without an account", async ({ page }) => {
  await newList(page, "Groceries");
  await add(page, "Milk");
  await add(page, "Bread");
  await page.getByRole("checkbox", { name: "Milk" }).check();
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByRole("checkbox").first()).toHaveAccessibleName("Bread");
  await page.getByRole("button", { name: "Delete Bread" }).click();
  await expect(page.getByRole("checkbox", { name: "Bread" })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("checkbox", { name: "Bread" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("link", { name: "Groceries 1 thing left" })).toBeVisible();
});

test("two people share a list, also when one is offline", async ({ browser }) => {
  // The list starts out without an account, and comes along when signing in.
  const context = await browser.newContext();
  const first = await context.newPage();
  const list = await newList(first, "Groceries");
  await add(first, "Milk");
  await synced(first, 2);
  await first.close();
  const anna = await signIn(context, unique("Anna"));
  await synced(anna);
  await anna.goto(`${list}/sharing`);
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();

  const name = unique("Bert");
  const bert = await signIn(browser, name, new URL(link).pathname);
  await bert.getByRole("button", { name: "Join Groceries" }).click();
  await expect(bert).toHaveURL(new RegExp(`${list}$`));
  await expect(bert.getByRole("checkbox", { name: "Milk" })).toBeVisible();

  await anna.goto(list);
  await goOffline(bert);
  await add(bert, "Bread");
  await anna.getByRole("checkbox", { name: "Milk" }).check();
  await synced(anna);
  await bert.context().setOffline(false);
  await expect(anna.getByRole("checkbox", { name: "Bread" })).toBeVisible();
  await expect(bert.getByRole("checkbox", { name: "Milk" })).toBeChecked();

  // Someone who is removed no longer sees the list.
  await anna.goto(`${list}/sharing`);
  await anna.getByLabel(`Access for ${name}`).selectOption("remove");
  await expect(bert.getByText("The list was deleted, or isn’t shared with you.")).toBeVisible();
});
