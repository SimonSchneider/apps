import { expect, test } from "@playwright/test";
import { chooseExport, places, signIn, startEmpty, synced, unique } from "./helpers.ts";

test("two people share an economy, and only those who may edit import", async ({ browser }) => {
  // It starts out without an account, and comes along when signing in.
  const context = await browser.newContext();
  const first = await context.newPage();
  await startEmpty(first);
  await first.goto("/more/sharing");
  await first.getByLabel("Name of the economy").fill("Home");
  await first.getByLabel("Name of the economy").blur();
  await expect(first.getByText("Sign in to invite others.")).toBeVisible();
  await synced(first, 2);
  await first.close();
  const anna = await signIn(context, unique("Anna"));
  await synced(anna);
  await anna.goto("/more/sharing");
  await expect(anna.getByLabel("Name of the economy")).toHaveValue("Home");
  await anna.getByLabel("Access for the invited").selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();

  const name = unique("Bert");
  const bert = await signIn(browser, name, new URL(link).pathname);
  await expect(bert.getByText("invited you to the economy Home")).toBeVisible();
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await places(bert).getByRole("link", { name: "More" }).click();
  await expect(bert.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(bert.getByText("2 people take part")).toBeVisible();

  // Someone who can only view isn't offered the import, and can't use it.
  await expect(bert.getByRole("link", { name: /^Import from pefigo/ })).toBeHidden();
  await bert.goto("/more/import");
  await expect(bert.getByText("You can view this economy, but not change it.")).toBeVisible();

  // As an editor, Bert imports, and Anna has it.
  await anna.reload();
  await anna.getByLabel(`Access for ${name}`).selectOption("editor");
  await expect(bert.getByLabel("Export of pefigo")).toBeAttached();
  await chooseExport(bert);
  await bert.getByRole("button", { name: "Import", exact: true }).click();
  await expect(bert.getByText("Everything in the file is here")).toBeVisible();
  await synced(bert);
  await anna.goto("/more/import");
  await chooseExport(anna);
  await expect(anna.getByText("Nothing: everything in this file is here already.")).toBeVisible();

  // Someone who is removed no longer has the economy.
  await anna.goto("/more/sharing");
  await anna.getByLabel(`Access for ${name}`).selectOption("remove");
  await expect(bert.getByRole("button", { name: "Start empty" })).toBeVisible();
});
