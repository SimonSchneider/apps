import { expect, test } from "@playwright/test";
import { passkeysUrl, setupCode } from "platform/e2e/config.ts";
import { deviceWithPasskeys, newPlace, newProperty, openedAgain, synced } from "./helpers.ts";

test.use({ baseURL: passkeysUrl });

test("an account by the setup code, another by an invitation, and a backup", async ({ browser, request }) => {
  const anna = await deviceWithPasskeys(browser);
  await anna.goto("/signin");
  await anna.getByLabel("Setup code").fill(setupCode);
  await anna.getByLabel("Your name").fill("Anna");
  await anna.getByRole("button", { name: "Create account" }).click();
  await openedAgain(anna);
  const property = await newProperty(anna, "The cottage");
  await newPlace(anna, "Barn");
  await synced(anna);
  await anna.goto(`${property}/sharing`);
  await anna.getByRole("button", { name: "Invite someone" }).click();

  const bert = await deviceWithPasskeys(browser);
  await bert.goto(await anna.getByLabel("Invitation link").inputValue());
  await expect(bert.getByText("Anna invited you to the property The cottage")).toBeVisible();
  await bert.getByLabel("Your name").fill("Bert");
  await bert.getByRole("button", { name: "Create account and join" }).click();
  await expect(bert.getByRole("link", { name: /^Barn/ })).toBeVisible();

  await anna.goto("/account");
  await anna.getByRole("button", { name: "Create a backup token" }).click();
  const token = await anna.getByLabel("Backup token", { exact: true }).inputValue();
  const backup = await request.get("/api/backup", { headers: { Authorization: `Bearer ${token}` } });
  expect((await backup.json()).entities).toHaveLength(2);

  await anna.getByRole("button", { name: "Sign out", exact: true }).click();
  // It ends on the start page, which says so. Going elsewhere before that would be overtaken by it.
  await expect(anna.getByRole("status")).toHaveText("You’re signed out");
  await expect(anna.getByRole("button", { name: "New property" })).toBeVisible();
  await anna.goto("/signin");
  await anna.getByRole("button", { name: "Sign in" }).click();
  await expect(anna.getByRole("heading", { name: "The cottage" })).toBeVisible();

  // Deleting the account leaves what's shared to the others.
  await anna.goto("/account");
  await anna.getByRole("link", { name: "Delete account" }).click();
  await expect(anna.getByText("The cottage: Bert")).toBeVisible();
  await anna.getByRole("button", { name: "Delete my account" }).click();
  await anna.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(anna.getByRole("status")).toHaveText("Your account is deleted");
  await expect(anna.getByRole("button", { name: "New property" })).toBeVisible();
  await expect(anna.getByRole("link", { name: /^The cottage/ })).toBeHidden();
  await anna.goto("/signin");
  await anna.getByRole("button", { name: "Sign in" }).click();
  await expect(anna.getByRole("alert")).toContainText("isn’t known here");
  await bert.reload();
  await expect(bert.getByRole("link", { name: /^Barn/ })).toBeVisible();
});
