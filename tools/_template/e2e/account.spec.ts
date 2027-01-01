import { expect, test } from "@playwright/test";
import { passkeysUrl, setupCode } from "platform/e2e/config.ts";
import { add, deviceWithPasskeys, newList, openedAgain, synced } from "./helpers.ts";

test.use({ baseURL: passkeysUrl });

test("an account by the setup code, another by an invitation, and a backup", async ({ browser, request }) => {
  const anna = await deviceWithPasskeys(browser);
  await anna.goto("/signin");
  await anna.getByLabel("Setup code").fill(setupCode);
  await anna.getByLabel("Your name").fill("Anna");
  await anna.getByRole("button", { name: "Create account" }).click();
  await openedAgain(anna);
  const list = await newList(anna, "Groceries");
  await add(anna, "Milk");
  await synced(anna);
  await anna.goto(`${list}/sharing`);
  await anna.getByRole("button", { name: "Invite someone" }).click();

  const bert = await deviceWithPasskeys(browser);
  await bert.goto(await anna.getByLabel("Invitation link").inputValue());
  await expect(bert.getByText("Anna invited you to the list Groceries")).toBeVisible();
  await bert.getByLabel("Your name").fill("Bert");
  await bert.getByRole("button", { name: "Create account and join" }).click();
  await expect(bert.getByRole("checkbox", { name: "Milk" })).toBeVisible();

  await anna.goto("/account");
  await anna.getByRole("button", { name: "Create a backup token" }).click();
  const token = await anna.getByLabel("Backup token", { exact: true }).inputValue();
  const backup = await request.get("/api/backup", { headers: { Authorization: `Bearer ${token}` } });
  expect((await backup.json()).entities).toHaveLength(2);

  await anna.getByRole("button", { name: "Sign out", exact: true }).click();
  // It ends on the start page, which says so. Going elsewhere before that would be overtaken by it.
  await expect(anna.getByRole("status")).toHaveText("You’re signed out");
  await expect(anna.getByRole("button", { name: "New list" })).toBeVisible();
  await anna.goto("/signin");
  await anna.getByRole("button", { name: "Sign in" }).click();
  await expect(anna.getByRole("link", { name: /^Groceries/ })).toBeVisible();

  // Deleting the account leaves what's shared to the others.
  await anna.goto("/account");
  await anna.getByRole("link", { name: "Delete account" }).click();
  await expect(anna.getByText("Groceries: Bert")).toBeVisible();
  await anna.getByRole("button", { name: "Delete my account" }).click();
  await anna.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(anna.getByRole("status")).toHaveText("Your account is deleted");
  await expect(anna.getByRole("button", { name: "New list" })).toBeVisible();
  await expect(anna.getByRole("link", { name: /^Groceries/ })).toBeHidden();
  await anna.goto("/signin");
  await anna.getByRole("button", { name: "Sign in" }).click();
  await expect(anna.getByRole("alert")).toContainText("isn’t known here");
  await bert.reload();
  await expect(bert.getByRole("checkbox", { name: "Milk" })).toBeVisible();
});
