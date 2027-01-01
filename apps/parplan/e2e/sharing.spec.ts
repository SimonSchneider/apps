import { expect, test } from "@playwright/test";
import { endSession, readInvitation } from "platform/e2e/helpers.ts";
import { addPeriod, goOffline, newPlan, signIn, synced, unique } from "./helpers.ts";

test("two people plan together, also when one is offline", async ({ browser }) => {
  // The plan starts out without an account, and comes along when signing in.
  const context = await browser.newContext();
  const first = await context.newPage();
  const plan = await newPlan(first);
  await synced(first, 4);
  await first.close();
  const kimName = unique("Kim");
  const kim = await signIn(context, kimName);
  await synced(kim);
  // The plan's name leads to the page about the plan: its name, who is in it, and deleting it.
  await kim.goto(plan);
  await kim.getByRole("link", { name: "Ledighet med Ada: namn och personer" }).click();
  await expect(kim).toHaveURL(new RegExp(`${plan}/sharing$`));
  await expect(kim.getByRole("heading", { name: "Planen", exact: true })).toBeVisible();
  await expect(kim.getByLabel("Planens namn")).toHaveValue("Ledighet med Ada");
  await expect(kim.getByRole("button", { name: "Ta bort planen" })).toBeVisible();
  await kim.getByRole("button", { name: "Bjud in någon" }).click();
  const link = await kim.getByLabel("Inbjudningslänk").inputValue();

  // Whoever follows the link reads what it's for before signing in.
  await readInvitation(browser, link, `${kimName} har bjudit in dig till planen`, "Logga in");
  const name = unique("Robin");
  const robin = await signIn(browser, name, new URL(link).pathname);
  await robin.getByRole("button", { name: /Gå med i/ }).click();
  await expect(robin).toHaveURL(new RegExp(`${plan}$`));
  await expect(kim.getByLabel(`Behörighet för ${name}`)).toHaveValue("editor");

  // Changes show up on the other's screen.
  await kim.goto(plan);
  await addPeriod(kim, "Kim", "2027-01-04", "2027-06-30");
  await expect(robin.getByRole("button", { name: /^Kim med Ada/ })).toBeVisible();

  // Both change the same period, one of them without a connection.
  await goOffline(robin);
  await robin.getByRole("button", { name: /^Kim med Ada/ }).click();
  await robin.getByRole("dialog").getByLabel("Sista dagen").fill("2027-07-31");
  await robin.getByRole("dialog").getByRole("button", { name: /^Spara/ }).click();
  await addPeriod(robin, "Robin", "2027-08-01", "2027-12-31", 5);
  await kim.getByRole("button", { name: /^Kim med Ada/ }).click();
  await kim.getByRole("dialog").getByRole("radio", { name: "6", exact: true }).check();
  await kim.getByRole("dialog").getByRole("button", { name: /^Spara/ }).click();
  await synced(kim);
  await robin.context().setOffline(false);
  for (const page of [kim, robin]) {
    await expect(page.getByRole("button", { name: /^Kim med Ada 4 jan\.? – 31 juli 2027 6 dagar/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Robin med Ada/ })).toBeVisible();
  }
  const numbers = await kim.locator(".tiles strong").allTextContents();
  await expect(robin.locator(".tiles strong")).toHaveText(numbers);

  // Someone who is removed no longer sees the plan.
  await kim.goto(`${plan}/sharing`);
  await kim.getByLabel(`Behörighet för ${name}`).selectOption("remove");
  // It asks first, as Robin would need a new invitation.
  const question = kim.getByRole("dialog", { name: `Ta bort ${name} från Ledighet med Ada?` });
  await question.getByRole("button", { name: "Avbryt" }).click();
  await expect(kim.getByLabel(`Behörighet för ${name}`)).toHaveValue("editor");
  await kim.getByLabel(`Behörighet för ${name}`).selectOption("remove");
  await question.getByRole("button", { name: "Ta bort" }).click();
  await expect(robin.getByRole("button", { name: /^Kim med Ada/ })).toBeHidden();
});

test("someone who may only look can't change anything", async ({ browser }) => {
  const kim = await signIn(browser, unique("Kim"));
  const plan = await newPlan(kim);
  await addPeriod(kim, "Kim", "2027-01-04", "2027-06-30");
  await synced(kim);
  await kim.goto(`${plan}/sharing`);
  await kim.getByLabel("Den inbjudna").selectOption("viewer");
  await kim.getByRole("button", { name: "Bjud in någon" }).click();
  const viewer = await signIn(browser, unique("Farmor"), new URL(await kim.getByLabel("Inbjudningslänk").inputValue()).pathname);
  await viewer.getByRole("button", { name: /Gå med i/ }).click();
  await expect(viewer.getByText("Du kan se planen, men inte ändra den.")).toBeVisible();
  // The name isn't theirs to change, so it doesn't lead anywhere.
  await expect(viewer.getByRole("heading", { name: "Ledighet med Ada" }).getByRole("link")).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: /^Kim med Ada/ })).toBeDisabled();
  await expect(viewer.getByRole("button", { name: /^Lägg till/ })).toHaveCount(0);
  await viewer.getByRole("link", { name: "Kalender" }).click();
  await expect(viewer.getByRole("button", { name: / 4 januari/ })).toBeDisabled();
  await viewer.getByRole("link", { name: "Familj" }).click();
  // What can't be changed reads as text: no frame, and a date as it's written elsewhere.
  const salary = viewer.getByRole("region", { name: "Kim", exact: true }).getByLabel("Månadslön");
  await expect(salary).toBeDisabled();
  await expect(salary).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(viewer.getByLabel("Född, eller beräknad födsel")).toHaveValue(/^4 jan\.? 2027$/);
  await expect(viewer.getByLabel("Börjar förskolan")).toHaveValue("–");
  await expect(kim.getByLabel("Planens namn")).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");

  // The only owner can't leave. Whoever was invited can, and needs a new invitation after that.
  await expect(kim.getByText("Du är ensam ägare. Gör någon annan till ägare först om du vill lämna planen.")).toBeVisible();
  await expect(kim.getByRole("button", { name: "Lämna planen" })).toBeHidden();
  await viewer.goto("/plans");
  await viewer.getByRole("link", { name: /Ledighet med Ada/ }).click();
  await viewer.getByRole("link", { name: "2 med" }).click();
  await viewer.getByRole("button", { name: "Lämna planen" }).click();
  const question = viewer.getByRole("dialog", { name: "Lämna Ledighet med Ada?" });
  await expect(question).toContainText("Du behöver en ny inbjudan för att komma tillbaka.");
  await question.getByRole("button", { name: "Lämna" }).click();
  await expect(viewer).toHaveURL(/\/plans$/);
  await expect(viewer.getByRole("link", { name: /Ledighet med Ada/ })).toHaveCount(0);
  // The way back doesn't lead into the plan that was left.
  await viewer.goBack();
  await expect(viewer).toHaveURL(/\/plans$/);
  await expect(viewer.getByRole("heading", { name: "Finns inte här" })).toHaveCount(0);
  await expect(kim.getByRole("list", { name: "Personer" }).getByRole("listitem")).toHaveCount(1);
});

test("an ended session is said, with a way to sign in that a finger hits", async ({ browser }) => {
  const page = await signIn(browser, unique("Kim"));
  await endSession(page, { text: "Du är utloggad", signIn: "Logga in" });
});
