import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { addPeriod, leavesAccount, newPlan, signIn, synced, unique } from "./helpers.ts";

const backup = (...args: string[]) => promisify(execFile)(new URL("../../../backup/backup", import.meta.url).pathname, args);

test("a program downloads someone's plans with a token", async ({ browser, baseURL }, info) => {
  const page = await signIn(browser, unique("Kim"));
  await newPlan(page, { name: "Ada" });
  await addPeriod(page, "Kim", "2027-01-04", "2027-06-30");
  await page.goto("/account");
  await expect(page.getByText("Allt är synkat")).toBeVisible();
  await page.getByRole("button", { name: "Skapa en kod" }).click();
  const token = await page.getByLabel("Ny kod").inputValue();
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/parplan-backups.png`, fullPage: true });

  const folder = info.outputPath("backups");
  const apps = info.outputPath("apps.json");
  await writeFile(apps, JSON.stringify([{ name: "parplan", url: baseURL }]));
  await mkdir(`${folder}/tokens`, { recursive: true });
  await writeFile(`${folder}/tokens/parplan`, token);
  await backup("--apps", apps, folder);
  const [day] = await readdir(`${folder}/parplan`);
  const { entities } = JSON.parse(await readFile(`${folder}/parplan/${day}`, "utf8")) as { entities: { type: string; fields: Record<string, unknown> }[] };
  expect(entities.filter((e) => e.type === "child").map((e) => e.fields["name"])).toEqual(["Ada"]);
  expect(entities.filter((e) => e.type === "parent").map((e) => e.fields["name"]).sort()).toEqual(["Kim", "Robin"]);

  // The file goes back into the app, here on another account.
  const other = await signIn(browser, unique("Robin"));
  await other.goto("/account");
  await other.getByLabel("Läs in en fil").setInputFiles(`${folder}/parplan/${day}`);
  await expect(other).toHaveURL(/\/plans\/[^/]+$/);
  await expect(other.getByRole("heading", { name: "Ledighet med Ada" })).toBeVisible();
  await expect(other.getByRole("button", { name: /^Kim med Ada/ })).toBeVisible();
  await synced(other);
  await other.reload();
  await expect(other.getByRole("button", { name: /^Kim med Ada/ })).toBeVisible(); // so the server took it

  await page.reload();
  await expect(page.getByText(/användes senast/)).toBeVisible();
  await page.getByRole("button", { name: /^Ta bort koden från/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ta bort" }).click();
  await expect(page.getByRole("list", { name: "Koder för säkerhetskopior" })).toBeHidden();
  await expect(backup("--apps", apps, folder)).rejects.toThrow(/doesn't know this token/);
});

test("without an account, plans can be saved in a file and read again", async ({ page }) => {
  await newPlan(page, { name: "Ada" });
  await page.goto("/account");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Spara en fil" }).click();
  const saved = await saving;
  const file = await saved.path();
  await expect(page.getByRole("status")).toHaveText(`Sparad som ${saved.suggestedFilename()}`);
  await expect(page.getByLabel("Läs in en fil")).toHaveAttribute("accept", ".json,application/json");
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/parplan-file.png`, fullPage: true });
  await page.getByLabel("Läs in en fil").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("status")).toContainText("ingen säkerhetskopia");
  await page.getByLabel("Läs in en fil").setInputFiles(file);
  await expect(page.getByRole("status")).toContainText("Planen är inläst");
  await page.goto("/plans");
  await expect(page.getByRole("link", { name: /^Ledighet med Ada/ })).toHaveCount(2);
  await expect(page.getByRole("link", { name: /^Ledighet med Ada \(kopia\)/ })).toBeVisible();
});

test("the account has what every app has, and deleting it ends on the start screen", async ({ browser }) => {
  const page = await signIn(browser, unique("Kim"));
  await leavesAccount(page, { signOut: "Logga ut", signOutOthers: "Logga ut andra enheter", passkey: "nyckel", passkeys: "Nycklar", cancel: "Avbryt", createToken: "Skapa en kod", deleteAccount: "Ta bort kontot", deleteMine: "Ta bort mitt konto", saving: "”Spara en fil” under Konto", deleted: "Ditt konto är borttaget", today: new Date().toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" }), tokens: "Koder för säkerhetskopior" });
  await expect(page.getByRole("button", { name: "Skapa en plan" })).toBeVisible();
});
