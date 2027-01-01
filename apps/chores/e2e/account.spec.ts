import { expect, test } from "@playwright/test";
import { passkeysUrl, setupCode } from "platform/e2e/config.ts";
import { add, deviceWithPasskeys, group, newList, openedAgain, synced, tick } from "./helpers.ts";

test.use({ baseURL: passkeysUrl });

test("an account by the setup code, another by an invitation, and a backup", async ({ browser, request }) => {
  const anna = await deviceWithPasskeys(browser);
  await anna.goto("/signin");
  await anna.getByLabel("Setup code").fill(setupCode);
  await anna.getByLabel("Your name").fill("Anna");
  await anna.getByRole("button", { name: "Create account" }).click();
  await openedAgain(anna);
  const list = await newList(anna, "Home");
  await add(anna, "Bins");
  await synced(anna);
  await anna.goto(`${list}/settings`);
  await anna.getByRole("button", { name: "Invite someone" }).click();

  const bert = await deviceWithPasskeys(browser);
  await bert.goto(await anna.getByLabel("Invitation link").inputValue());
  await expect(bert.getByText("Anna invited you to the list Home")).toBeVisible();
  await bert.getByLabel("Your name").fill("Bert");
  await bert.getByRole("button", { name: "Create account and join" }).click();
  await expect(tick(bert, "Bins")).toBeVisible();

  await tick(bert, "Bins").click();
  await anna.goto(list);
  await group(anna, "Done today").click();
  await expect(anna.getByText("Done by Bert")).toBeVisible();

  await anna.goto("/account");
  await anna.getByRole("button", { name: "Create a backup token" }).click();
  const token = await anna.getByLabel("Backup token", { exact: true }).inputValue();
  const backup = await request.get("/api/backup", { headers: { Authorization: `Bearer ${token}` } });
  expect((await backup.json()).entities).toHaveLength(3);

  await anna.getByRole("button", { name: "Sign out", exact: true }).click();
  // It ends on the start page, which says so. Going elsewhere before that would be overtaken by it.
  await expect(anna.getByRole("status")).toHaveText("You’re signed out");
  await expect(anna.getByRole("button", { name: "New list" })).toBeVisible();
  await anna.goto("/signin");
  await anna.getByRole("button", { name: "Sign in" }).click();
  await expect(tick(anna, "Bins")).toBeVisible();
});
