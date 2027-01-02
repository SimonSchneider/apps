import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { addPhotos, drawn, heatPump, signIn, synced, thumbnails, unique } from "./helpers.ts";

const backup = (...args: string[]) => promisify(execFile)(new URL("../../../backup/backup", import.meta.url).pathname, args);

test("a saved file has the photos, and opens on a device that has nothing else", async ({ browser, page }) => {
  await heatPump(page);
  await addPhotos(page, "icon-192.png", "icon-512.png");
  await page.goto("/account");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a file" }).click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toMatch(/^homestead-\d{4}-\d\d-\d\d\.homestead$/);
  await expect(page.getByRole("status")).toHaveText(`Saved as ${saved.suggestedFilename()}`);
  const file = await saved.path();
  expect((await readFile(file)).subarray(0, 17).toString()).toBe("homestead file 1 ");

  // Nobody is signed in there, so the photos can only come from the file.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/account");
  await other.getByLabel("Open a file").setInputFiles(file);
  await expect(other.getByRole("heading", { name: "The cottage", level: 1 })).toBeVisible();
  await other.getByRole("link", { name: /^Hall/ }).click();
  await other.getByRole("link", { name: /^Heat pump/ }).click();
  await expect.poll(() => drawn(thumbnails(other).locator("img"))).toEqual([true, true]);

  // A file that was cut short is refused, and so is one from before there were photos that isn't the app's.
  const open = page.getByLabel("Open a file");
  await open.setInputFiles({ name: "cut.homestead", mimeType: "application/octet-stream", buffer: (await readFile(file)).subarray(0, -10) });
  await expect(page.getByRole("status")).toContainText("isn’t a file from Homestead");
  await open.setInputFiles(file);
  await expect(page.getByRole("heading", { name: "The cottage (copy)" })).toBeVisible();
});

test("a program downloads everything with its photos, and the app opens what it made", async ({ browser, baseURL }, info) => {
  const anna = await signIn(browser, unique("Anna"));
  await heatPump(anna);
  await addPhotos(anna, "icon-192.png");
  await synced(anna);
  await anna.goto("/account");
  await expect(anna.getByRole("listitem").filter({ hasText: "Photos" })).toContainText("All on this device");
  await anna.getByRole("button", { name: "Create a backup token" }).click();
  const token = await anna.getByLabel("Backup token", { exact: true }).inputValue();

  const folder = info.outputPath("backups");
  const apps = info.outputPath("apps.json");
  await writeFile(apps, JSON.stringify([{ name: "homestead", url: baseURL }]));
  await mkdir(`${folder}/tokens`, { recursive: true });
  await writeFile(`${folder}/tokens/homestead`, `${token}\n`);
  expect((await backup("--apps", apps, folder)).stdout).toContain("1 new photos");
  expect((await backup("--apps", apps, folder)).stdout).toContain("nothing new");
  expect(await readdir(`${folder}/homestead/uploads`)).toHaveLength(1);
  const days = (await readdir(`${folder}/homestead`)).filter((f) => f.endsWith(".json"));
  expect(days).toHaveLength(1);
  const day = `${folder}/homestead/${days[0]}`;
  expect((await backup("pack", day)).stdout).toContain("Open it in the app under Account, Files.");

  const bert = await signIn(browser, unique("Bert"));
  await bert.goto("/account");
  await bert.getByLabel("Open a file").setInputFiles(day.replace(/json$/, "homestead"));
  await expect(bert.getByRole("heading", { name: "The cottage", level: 1 })).toBeVisible();
  await bert.getByRole("link", { name: /^Hall/ }).click();
  await bert.getByRole("link", { name: /^Heat pump/ }).click();
  await expect.poll(() => drawn(thumbnails(bert).locator("img"))).toEqual([true]);
  // The backup as it is opens too.
  const first = bert.url();
  await bert.goto("/account");
  await bert.getByLabel("Open a file").setInputFiles(day);
  await expect(bert.getByRole("status")).toHaveText("1 property added");
  expect(bert.url()).not.toBe(first);
  await synced(bert);
  await bert.getByRole("link", { name: /^Hall/ }).click();
  await bert.getByRole("link", { name: /^Heat pump/ }).click();
  await expect.poll(() => drawn(thumbnails(bert).locator("img"))).toEqual([true]);
});
