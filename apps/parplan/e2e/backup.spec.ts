import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { newPlan, signIn, unique } from "./helpers.ts";

const backup = (...args: string[]) => promisify(execFile)(new URL("../../../backup/backup", import.meta.url).pathname, args);

test("a program downloads someone's plans with a token", async ({ browser, baseURL }, info) => {
  const page = await signIn(browser, unique("Kim"));
  await newPlan(page, { name: "Ada" });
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

  await page.reload();
  await expect(page.getByText(/användes senast/)).toBeVisible();
  await page.getByRole("button", { name: /^Ta bort koden från/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ta bort" }).click();
  await expect(page.getByRole("list", { name: "Koder för säkerhetskopior" })).toBeHidden();
  await expect(backup("--apps", apps, folder)).rejects.toThrow(/doesn't know this token/);
});
