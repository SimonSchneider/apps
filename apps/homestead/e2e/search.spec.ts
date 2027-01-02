import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { addFact, goOffline, heatPump, signIn, synced, unique } from "./helpers.ts";

const pdf = new URL("./files/heat-pump.pdf", import.meta.url).pathname;
const field = (page: Page) => page.getByRole("searchbox", { name: "Search The cottage" });
/** What was found, a line for each: "Heat pump Hall". */
const found = (page: Page, kind: string) => page.locator("section", { has: page.getByRole("heading", { name: kind, exact: true }) }).locator(".rows a");

/** A heat pump with its filter's size and its manual, and the search of its property open. */
async function cottage(page: Page): Promise<void> {
  const thing = await heatPump(page);
  await addFact(page, "Filter", "G4, 250 × 300 mm");
  await page.getByLabel("Add a PDF").setInputFiles(pdf);
  await expect(page.getByRole("link", { name: /^heat-pump/ })).toBeVisible();
  await page.goto(thing.replace(/\/things\/.*/, ""));
  await page.getByRole("link", { name: "Search The cottage" }).click();
  await expect(field(page)).toBeFocused();
}

test("search finds what's on the property by its name and by what it says, also in manuals", async ({ page }) => {
  await cottage(page);
  await expect(page.getByText(/^A name, a serial number/)).toBeVisible();
  await field(page).fill("nothing-like-it");
  await expect(page.getByText("Nothing here has that.")).toBeVisible();

  // What's called it, what's good to know, and the page of the manual that says it.
  await field(page).fill("Filter");
  await expect(found(page, "Good to know")).toHaveText(["FilterHeat pumpG4, 250 × 300 mm"]);
  await expect(found(page, "Manuals")).toHaveText(["heat-pumpPage 2Care Clean the particle filter twice a year. Descale the condenser with citric acid."]);
  await expect(found(page, "Manuals").locator("mark")).toHaveText(["filter"]);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Good to know", "Manuals"]);

  // The manual opens at that page, and the search is as it was on the way back.
  await found(page, "Manuals").click();
  await expect(page.locator(".page-number")).toHaveText("Page 2 of 3");
  await expect(page.locator(".pages li").nth(1)).toBeInViewport();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(field(page)).toHaveValue("Filter");
  await expect(found(page, "Manuals")).toHaveCount(1);
  // The keyboard stays away from a search that's come back to.
  await expect(field(page)).not.toBeFocused();

  // Every word has to be there, and what's good to know opens what it's about.
  await field(page).fill("pump hall");
  await expect(found(page, "Things")).toHaveText(["Heat pumpHall"]);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Things"]);
  await field(page).fill("g4");
  await found(page, "Good to know").click();
  await expect(page.getByRole("heading", { name: "Heat pump", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(field(page)).toHaveValue("g4");
});

test("a manual's text reaches the others' devices, which search it without a connection", async ({ browser }) => {
  const name = unique("Anna");
  const anna = await signIn(browser, name);
  await cottage(anna);
  await field(anna).fill("alarm");
  await expect(found(anna, "Manuals")).toHaveCount(1);
  await synced(anna);

  const phone = await signIn(browser, name);
  await phone.goto("/account");
  await expect(phone.getByRole("listitem").filter({ hasText: "Photos and manuals" })).toContainText("All on this device");
  await phone.goto("/properties");
  await phone.getByRole("link", { name: /^The cottage/ }).click();
  await goOffline(phone);
  await phone.getByRole("link", { name: "Search The cottage" }).click();
  await field(phone).fill("värmepumpen 220");
  await expect(found(phone, "Manuals")).toHaveText(["heat-pumpPage 3Alarms Alarm 220 means high pressure. Rengör filtret och starta om värmepumpen."]);
  await found(phone, "Manuals").click();
  await expect(phone.locator(".page-number")).toHaveText("Page 3 of 3");
});

/** A saved file as it was before manuals had their text: without the text, and without saying that there is one. */
function withoutWords(file: Buffer): Buffer {
  const line = file.indexOf("\n");
  const size = Number(file.subarray(0, line).toString().split(" ").at(-1));
  const saved = JSON.parse(file.subarray(line + 1, line + 1 + size).toString()) as { entities: { fields: { words?: string } }[]; uploads: { id: string; type: string; size: number }[] };
  const words = new Set(saved.entities.flatMap((e) => (e.fields.words ? [e.fields.words] : [])));
  for (const e of saved.entities) delete e.fields.words;
  let at = line + 1 + size;
  const kept = saved.uploads.flatMap((upload) => {
    const data = file.subarray(at, (at += upload.size));
    return words.has(upload.id) ? [] : [{ upload, data }];
  });
  expect(kept.length).toBe(saved.uploads.length - 1);
  const json = Buffer.from(JSON.stringify({ ...saved, uploads: kept.map(({ upload }) => upload) }));
  return Buffer.concat([Buffer.from(`homestead file 1 ${json.length}\n`), json, ...kept.map(({ data }) => data)]);
}

test("a manual from before they had their text is read at the first search", async ({ page, browser }) => {
  await cottage(page);
  await field(page).fill("alarm");
  await expect(found(page, "Manuals")).toHaveCount(1);
  await page.goto("/account");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a file" }).click();
  const old = withoutWords(await readFile(await (await saving).path()));

  // On another device, which never had the text.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/account");
  await other.getByLabel("Open a file").setInputFiles({ name: "homestead.file", mimeType: "application/octet-stream", buffer: old });
  await expect(other.getByRole("heading", { name: "The cottage", level: 1 })).toBeVisible();
  await other.getByRole("link", { name: "Search The cottage" }).click();
  await field(other).fill("alarm");
  await expect(found(other, "Manuals")).toHaveText(["heat-pumpPage 3Alarms Alarm 220 means high pressure. Rengör filtret och starta om värmepumpen."]);
  await expect(other.getByText(/^Reading 1 manual/)).toBeHidden();
});

test("search is in Swedish too", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "sv-SE" })).newPage();
  await page.goto("/properties");
  await page.getByRole("button", { name: "Ny fastighet" }).click();
  await page.getByLabel("Namn").fill("Torpet");
  await page.getByRole("button", { name: "Skapa fastigheten" }).click();
  await page.getByRole("link", { name: "Sök i Torpet" }).click();
  await expect(page.getByRole("heading", { name: "Sök", level: 1 })).toBeVisible();
  await expect(page.getByText(/^Ett namn, ett serienummer/)).toBeVisible();
  await page.getByRole("searchbox", { name: "Sök i Torpet" }).fill("värmepump");
  await expect(page.getByText("Inget här har det.")).toBeVisible();
});

for (const width of [320, 412]) {
  test(`search fits a phone that's ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await cottage(page);
    await field(page).fill("pump");
    await expect(found(page, "Manuals")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}
