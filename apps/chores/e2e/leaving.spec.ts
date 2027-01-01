import { expect, test } from "@playwright/test";
import { add, leavesAccount, newList, signIn, synced, unique } from "./helpers.ts";

test("signing out other devices", async ({ browser }) => {
  const name = unique("Anna");
  const phone = await signIn(browser, name);
  const laptop = await signIn(browser, name);
  await laptop.goto("/account");
  await laptop.getByRole("button", { name: "Sign out other devices" }).click();
  await laptop.getByRole("dialog").getByRole("button", { name: "Sign out others" }).click();
  await expect(laptop.getByText("All other devices are signed out")).toBeVisible();
  await expect(phone.getByText("You’re signed out")).toBeVisible();
  await laptop.reload();
  await expect(laptop.getByText("Everything is synced")).toBeVisible();
});

test("deleting the account takes everything off the server and the device", async ({ browser }) => {
  const name = unique("Anna");
  const page = await signIn(browser, name);
  await newList(page, "Home");
  await add(page, "Bins");
  await synced(page);
  await page.goto("/account");
  await page.getByRole("link", { name: "Delete account" }).click();
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/delete.png` });
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("button", { name: "New list" })).toBeVisible();
  expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBe(1); // the one without an account
  // The same login starts over.
  const again = await signIn(page.context(), name);
  await again.goto("/");
  await expect(again.getByRole("button", { name: "New list" })).toBeVisible();
});

test("the account has what every app has, and deleting it ends on the start screen", async ({ browser }) => {
  const page = await signIn(browser, unique("Anna"));
  await leavesAccount(page, { today: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long" }) });
  await expect(page.getByRole("button", { name: "New list" })).toBeVisible();
});
