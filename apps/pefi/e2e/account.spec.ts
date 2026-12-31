import { expect, test } from "@playwright/test";
import { passkeysUrl, setupCode } from "platform/e2e/config.ts";
import { chooseExport, deviceWithPasskeys, openedAgain, places, synced } from "./helpers.ts";

test.use({ baseURL: passkeysUrl });

test("an account by the setup code, another by an invitation, and a backup", async ({ browser, request }) => {
  const anna = await deviceWithPasskeys(browser);
  await anna.goto("/signin");
  await anna.getByLabel("Setup code").fill(setupCode);
  await anna.getByLabel("Your name").fill("Anna");
  await anna.getByRole("button", { name: "Create account" }).click();
  await openedAgain(anna);
  await anna.goto("/more/import");
  await chooseExport(anna);
  await anna.getByRole("button", { name: "Import", exact: true }).click();
  await expect(anna.getByText("Everything in the file is here")).toBeVisible();
  await synced(anna);
  await anna.goto("/more/sharing");
  await anna.getByRole("button", { name: "Invite someone" }).click();

  const bert = await deviceWithPasskeys(browser);
  await bert.goto(await anna.getByLabel("Invitation link").inputValue());
  await expect(bert.getByText("Anna invited you to the economy My economy")).toBeVisible();
  await bert.getByLabel("Your name").fill("Bert");
  await bert.getByRole("button", { name: "Create account and join" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await places(bert).getByRole("link", { name: "More" }).click();
  await expect(bert.getByRole("heading", { name: "My economy" })).toBeVisible();

  // The backup has the economy and the 30 things that the export held.
  await anna.goto("/account");
  await anna.getByRole("button", { name: "Create a backup token" }).click();
  const token = await anna.getByLabel("Backup token", { exact: true }).inputValue();
  const backup = await request.get("/api/backup", { headers: { Authorization: `Bearer ${token}` } });
  expect((await backup.json()).entities).toHaveLength(31);

  await anna.getByRole("button", { name: "Sign out" }).click();
  // It ends on the start page. Going elsewhere before that would be overtaken by it.
  await expect(anna.getByRole("button", { name: "Start empty" })).toBeVisible();
  await anna.goto("/signin");
  await anna.getByRole("button", { name: "Sign in" }).click();
  await expect(places(anna)).toBeVisible();
  await anna.goto("/more");
  await expect(anna.getByRole("heading", { name: "My economy" })).toBeVisible();
});
