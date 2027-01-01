import { expect, test } from "@playwright/test";
import { endSession, readInvitation } from "platform/e2e/helpers.ts";
import { openFile, places, signIn, startEmpty, synced, unique } from "./helpers.ts";

test("two people share an economy, only those who may edit change it, and a saved file opens next to it", async ({ browser }) => {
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
  const annaName = unique("Anna");
  const anna = await signIn(context, annaName);
  await synced(anna);
  await anna.goto("/more/sharing");
  await expect(anna.getByLabel("Name of the economy")).toHaveValue("Home");
  await anna.getByLabel("Access for the invited").selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();

  // Whoever follows the link reads what it's for before signing in.
  await readInvitation(browser, link, `${annaName} invited you to the economy Home`);
  const name = unique("Bert");
  const bert = await signIn(browser, name, new URL(link).pathname);
  await expect(bert.getByText("invited you to the economy Home")).toBeVisible();
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await places(bert).getByRole("link", { name: "More" }).click();
  await expect(bert.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(bert.getByText("2 people take part")).toBeVisible();

  // Someone who can only view is told so on every screen, and reads a field as text: it has no frame.
  const viewing = bert.getByText("You can view this economy, but not change it.");
  await expect(viewing).toBeVisible();
  await bert.goto("/more/sharing");
  await expect(viewing).toBeVisible();
  await expect(bert.getByLabel("Name of the economy")).toBeDisabled();
  await expect(bert.getByLabel("Name of the economy")).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(anna.getByLabel("Name of the economy")).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");

  // They aren't offered to add an account.
  await bert.goto("/balances/accounts");
  await expect(bert.getByRole("heading", { level: 1, name: "Balances" })).toBeVisible();
  await expect(viewing).toBeVisible();
  await expect(bert.getByRole("link", { name: "Add an account" })).toHaveCount(0);

  // As an editor, Bert adds one, and Anna has it.
  await anna.reload();
  await anna.getByLabel(`Access for ${name}`).selectOption("editor");
  await expect(viewing).toBeHidden();
  await bert.getByRole("link", { name: "Add an account" }).first().click();
  const sheet = bert.getByRole("dialog", { name: "New account" });
  await sheet.getByLabel("Name").fill("Holiday fund");
  await sheet.getByRole("button", { name: "Add the account" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Holiday fund" })).toBeVisible();
  await synced(bert);
  await anna.goto("/balances/accounts");
  await expect(anna.getByRole("link", { name: /^Holiday fund/ })).toBeVisible();

  // A saved file that Bert opens is a new economy of his own. Home is as it was, for both.
  await bert.goto("/more/economies");
  await openFile(bert);
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await bert.goto("/balances/accounts");
  await expect(bert.getByRole("link", { name: /^Checking/ })).toBeVisible();
  await expect(bert.getByRole("link", { name: /^Holiday fund/ })).toHaveCount(0);
  await synced(bert);
  await bert.goto("/more/economies");
  await expect(bert.getByRole("button", { name: /^My economy/ })).toHaveAttribute("aria-pressed", "true");
  await bert.getByRole("button", { name: /^Home/ }).click();
  await anna.reload();
  await expect(anna.getByRole("link", { name: /^Holiday fund/ })).toBeVisible();
  await expect(anna.getByRole("link", { name: /^Checking/ })).toHaveCount(0);

  // Someone who is removed no longer has the economy, and still has their own.
  await anna.goto("/more/sharing");
  await anna.getByLabel(`Access for ${name}`).selectOption("remove");
  await anna.getByRole("dialog", { name: `Remove ${name} from Home?` }).getByRole("button", { name: "Remove" }).click();
  await bert.goto("/more/economies");
  await expect(bert.getByRole("button", { name: /^Home/ })).toHaveCount(0);
  await expect(bert.getByRole("button", { name: /^My economy/ })).toBeVisible();
});

test("an ended session is said, with a way to sign in that a finger hits", async ({ browser }) => {
  const page = await signIn(browser, unique("Anna"));
  await endSession(page);
});
