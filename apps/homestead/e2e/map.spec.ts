import { expect, test, type Page } from "@playwright/test";
import { newPlace, newProperty, reachesAccount, signIn, synced, unique } from "./helpers.ts";

/** Puts the building whose screen is open on the map, and leaves its shape open. */
async function putOnMap(page: Page): Promise<void> {
  await page.getByRole("link", { name: /^Shape on the map/ }).click();
  await page.getByRole("button", { name: "Put it on the map" }).click();
  await expect(page.getByLabel("Length")).toBeVisible();
}

const drawing = (page: Page, property = "The cottage") => page.getByRole("group", { name: `Map of ${property}` });

test("a building is drawn from its measurements, and opens from the map", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await expect(drawing(page)).toBeHidden();
  const house = await newPlace(page, "Main house");
  await putOnMap(page);
  await page.getByLabel("Length").fill("9,5"); // a comma is a point
  await page.getByLabel("Width", { exact: true }).fill("6");
  await page.getByRole("button", { name: "Hip" }).click();
  await page.getByLabel("Width", { exact: true }).fill("0"); // isn't saved, as no house is that
  await page.getByLabel("Width", { exact: true }).blur();
  await expect(page.getByLabel("Width", { exact: true })).toHaveValue("6");

  await page.getByRole("button", { name: "New door or window" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Door" }).click();
  await sheet.getByLabel("Middle, from the left").fill("2.5");
  await sheet.getByRole("button", { name: "Add it" }).click();
  await expect(page.getByRole("button", { name: /^Door Front · 0.9 × 2 m/ })).toBeVisible();

  await page.goto(property);
  await drawing(page).getByRole("link", { name: "Main house" }).click();
  await expect(page).toHaveURL(new RegExp(`${house}$`));
  await expect(page.getByRole("link", { name: "Shape on the map 9.5 × 6 m · hip roof" })).toBeVisible();

  // Off the map and back.
  await page.getByRole("link", { name: /^Shape on the map/ }).click();
  await page.getByRole("button", { name: "Take it off the map" }).click();
  await expect(page.getByRole("link", { name: "Shape on the map Not on the map yet" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: "Shape on the map 9.5 × 6 m · hip roof" })).toBeVisible();
  await reachesAccount(page, [`${property}/map`, `${house}/shape`]);

  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [property, `${property}/map`, `${house}/shape`]) {
    await page.goto(path);
    await expect(page.locator(".map").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
});

test("buildings and the ground are moved and drawn on the plan", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await putOnMap(page);
  await page.goto(property);
  await page.getByRole("link", { name: "Adjust the map" }).click();
  const plan = page.getByRole("group", { name: "The property from above" });
  const house = plan.getByRole("button", { name: "Move Main house" });
  const at = () => house.locator("polygon").getAttribute("points");

  // With a finger or a mouse. The plan grows with what's on it, so a second building would show that it moved.
  await page.getByLabel("Add to the map").selectOption({ label: "Path or road" });
  const box = (await plan.boundingBox())!;
  await expect(page.getByRole("button", { name: "Done" })).toBeDisabled();
  for (const [x, y] of [[0.2, 0.85], [0.5, 0.85], [0.8, 0.9]] as const) await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await page.getByRole("button", { name: "Take back the last" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByLabel("Name").fill("The drive");
  await page.getByLabel("Name").blur();
  await expect(page.getByRole("button", { name: "The drive", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(plan.getByRole("button", { name: /^Point/ })).toHaveCount(2);

  // A new point between two, which then can go.
  await plan.getByRole("button", { name: "New point after 1" }).press("ArrowUp");
  await expect(plan.getByRole("button", { name: /^Point/ })).toHaveCount(3);
  await plan.getByRole("button", { name: "Point 2", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Remove the point" }).click();
  await expect(plan.getByRole("button", { name: /^Point/ })).toHaveCount(2);

  const before = await at();
  const from = (await house.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 20, from.y + from.height / 2 - 30, { steps: 4 });
  await page.mouse.up();
  await expect.poll(at).not.toBe(before);
  const dragged = await at();
  await page.reload();
  await expect.poll(at).toBe(dragged);

  // What's on the ground is chosen by a tap, and only then moves.
  await plan.getByRole("button", { name: "Move The drive" }).press("Enter");
  await expect(page.getByRole("button", { name: "The drive", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Delete from the map" }).click();
  await expect(page.getByRole("button", { name: "The drive", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "The drive", exact: true })).toBeVisible();
});

test("in a wide window the map stays next to what's open", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await putOnMap(page);
  await page.goto(property);
  await newPlace(page, "Barn");
  await putOnMap(page);
  await page.goto(property);
  await drawing(page).getByRole("link", { name: "Barn" }).click();
  await expect(page.getByRole("heading", { name: "Barn", level: 1 })).toBeVisible();
  await expect(drawing(page).getByRole("link", { name: "Barn" })).toHaveAttribute("aria-current", "true");
  await drawing(page).getByRole("link", { name: "Main house" }).click();
  await expect(page.getByRole("heading", { name: "Main house", level: 1 })).toBeVisible();
});

test("what's late is marked on the map until it's done", async ({ page }) => {
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await putOnMap(page);
  await page.goBack();
  await page.getByRole("button", { name: "New task" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Sweep the chimney");
  await page.getByRole("dialog").getByLabel("First time").fill("2020-01-01");
  await page.getByRole("button", { name: "Create task" }).click();
  await page.goto(property);
  await drawing(page).getByRole("link", { name: "Main house, 1 late" }).click();
  await page.getByRole("button", { name: "Done: Sweep the chimney" }).click();
  await page.goto(property);
  await expect(drawing(page).getByRole("link", { name: "Main house", exact: true })).toBeVisible();
});

test("the map changes on everyone's devices", async ({ browser }) => {
  const name = unique("anna");
  const page = await signIn(browser, name);
  const property = await newProperty(page, "The cottage");
  await newPlace(page, "Main house");
  await putOnMap(page);
  await synced(page);
  const other = await signIn(browser, name, "/account");
  await other.goto(property);
  await expect(drawing(other).getByRole("link", { name: "Main house" })).toBeVisible();
});
