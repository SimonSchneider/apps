import { expect, test } from "@playwright/test";
import { newProperty } from "./helpers.ts";

test("someone whose phone is in Swedish gets the app in Swedish", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "sv-SE" })).newPage();
  await page.goto("/properties");
  await expect(page.locator("html")).toHaveAttribute("lang", "sv");
  await page.getByRole("button", { name: "Ny fastighet" }).click();
  await page.getByLabel("Namn").fill("Torpet");
  await page.getByRole("button", { name: "Skapa fastigheten" }).click();
  await page.getByRole("button", { name: "Ny plats" }).click();
  await page.getByRole("dialog").getByLabel("Namn").fill("Ladan");
  await expect(page.getByRole("dialog").getByLabel("Vad det är")).toHaveValue("building");
  await page.getByRole("dialog").getByRole("button", { name: "Skapa platsen" }).click();
  await expect(page.getByRole("link", { name: "Ladan 0 saker" })).toBeVisible();
  // The shared screens too, with dates as Swedes write them.
  await page.getByRole("link", { name: "Konto" }).click();
  await expect(page.getByRole("heading", { name: "Konto" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Spara en fil" })).toBeVisible();
  await expect(page.getByLabel("Språk")).toHaveValue("sv");
});

test("another language can be chosen, and the device remembers it", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await page.goto("/account");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByLabel("Language").selectOption({ label: "Svenska" });
  await expect(page.getByRole("heading", { name: "Konto" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "sv");
  // What people wrote stays as they wrote it.
  await page.goto(property);
  await expect(page.getByRole("heading", { name: "The cottage" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ny plats" })).toBeVisible();
  // The server speaks it too: here, on its page for a sign-in that nobody began.
  await page.goto("/auth/callback");
  await expect(page.getByRole("heading", { name: "Det gick inte att logga in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tillbaka till Homestead" })).toBeVisible();
  await page.goto("/account");
  await page.getByLabel("Språk").selectOption({ label: "English" });
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
});
