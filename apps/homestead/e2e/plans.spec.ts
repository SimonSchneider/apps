import { expect, test, type Page } from "@playwright/test";
import { newPlace, newProperty, newThing, reachesAccount, signIn, synced, unique } from "./helpers.ts";

const plan = (page: Page, floor = "ground floor") => page.getByRole("group", { name: `Plan of Main house, ${floor}` });

/** A house with two rooms and a fuse box in the hall, with its plan open to adjust. Returns the house's address. */
async function house(page: Page): Promise<string> {
  await newProperty(page, "The cottage");
  const house = await newPlace(page, "Main house");
  await newPlace(page, "Hall");
  await newThing(page, "Fuse box");
  await page.goto(house);
  await newPlace(page, "Kitchen");
  await page.goto(house);
  await page.getByRole("link", { name: "Floor plans Not drawn yet" }).click();
  await page.getByRole("button", { name: "Draw the plan" }).click();
  return house;
}

const add = (page: Page, name: string) => page.locator(".chips").getByRole("button", { name, exact: true }).click();

test("rooms are drawn on a floor, and things get a spot", async ({ page }) => {
  const at = await house(page);
  await add(page, "Hall");
  await page.getByLabel("From left to right").fill("4");
  await page.getByLabel("From back to front").fill("5,5");
  await page.getByLabel("From back to front").blur();
  await add(page, "Kitchen");
  await expect(plan(page).getByRole("button", { name: "Move Kitchen" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("overlap")).toBeHidden();

  // A wall moves with the room on its other side. A room that's put on another is said to overlap it.
  const hall = () => plan(page).getByRole("button", { name: "Move Hall" }).locator("polygon").getAttribute("points");
  const before = await hall();
  await plan(page).getByRole("button", { name: "Move wall 4" }).press("ArrowRight");
  await expect.poll(hall).not.toBe(before);
  await expect(page.getByText("overlap")).toBeHidden();
  const kitchen = plan(page).getByRole("button", { name: "Move Kitchen" });
  for (let i = 0; i < 5; i++) await kitchen.press("ArrowLeft");
  await expect(page.getByText("Kitchen and Hall overlap.")).toBeVisible();
  for (let i = 0; i < 5; i++) await kitchen.press("ArrowRight");
  await expect(page.getByText("overlap")).toBeHidden();

  // A thing starts in the middle of its room. Dragged into another, it's in that one.
  await add(page, "Fuse box");
  const dot = plan(page).getByRole("button", { name: "Move Fuse box" });
  const from = (await dot.boundingBox())!;
  const to = (await kitchen.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * 0.8, { steps: 5 });
  await page.mouse.up();
  await add(page, "Door");
  await page.getByRole("button", { name: "Turn" }).click();
  await add(page, "Stairs");
  await expect(plan(page).getByRole("button", { name: "Move Stairs" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("link", { name: /^1 Fuse box Kitchen/ }).click();
  await expect(page.getByRole("heading", { name: "Fuse box", level: 1 })).toBeVisible();
  await expect(plan(page).getByRole("link", { name: "Fuse box" })).toBeVisible();
  await plan(page).getByRole("link", { name: "Kitchen" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Kitchen", level: 1 })).toBeVisible();
  await page.goto(at);
  await expect(page.getByRole("link", { name: "Floor plans 1 floor · 1 thing placed" })).toBeVisible();

  await reachesAccount(page, [`${at}/plan`]);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [`${at}/plan`, `${at}/plan?adjust`]) {
    await page.goto(path);
    await expect(plan(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
});

test("a building has a plan for each floor, and what's taken off can come back", async ({ page }) => {
  await house(page);
  await add(page, "Hall");
  await page.getByRole("button", { name: "Upstairs" }).click();
  await add(page, "Kitchen");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(plan(page, "upstairs").getByRole("link", { name: "Kitchen" })).toBeVisible();
  await expect(plan(page, "upstairs").getByRole("link", { name: "Hall" })).toBeHidden();
  await page.getByRole("button", { name: "Ground" }).click();
  await expect(plan(page).getByRole("link", { name: "Hall" })).toBeVisible();

  await page.getByRole("button", { name: "Adjust the plan" }).click();
  await plan(page).getByRole("button", { name: "Move Hall" }).press("Enter");
  await page.getByRole("button", { name: "Take off the plan" }).click();
  await expect(plan(page).getByRole("button", { name: "Move Hall" })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(plan(page).getByRole("button", { name: "Move Hall" })).toBeVisible();
});

test("the plan changes on everyone's devices", async ({ browser }) => {
  const name = unique("anna");
  const page = await signIn(browser, name);
  const at = await house(page);
  await add(page, "Hall");
  await add(page, "Fuse box");
  await synced(page);
  const other = await signIn(browser, name, "/account");
  await other.goto(`${at}/plan`);
  await expect(plan(other).getByRole("link", { name: "Fuse box" })).toBeVisible();
});

test("a house on the map gets its walls from its plan, or stays a box", async ({ page }) => {
  const at = await house(page);
  const size = async (name: string, long: string, deep: string) => {
    await add(page, name);
    await page.getByLabel("From left to right").fill(long);
    await page.getByLabel("From back to front").fill(deep);
    await page.getByLabel("From back to front").blur();
  };
  await size("Hall", "4", "6");
  await size("Kitchen", "5", "4");
  await page.goto(`${at}/shape`);
  await page.getByRole("button", { name: "Put it on the map" }).click();
  await page.getByLabel("Length").fill("9");
  await page.getByLabel("Width", { exact: true }).fill("6");
  await page.getByLabel("Width", { exact: true }).blur();
  const walls = page.getByRole("group", { name: "Walls" });
  await expect(walls.getByRole("button", { name: "As the floor plan" })).toHaveAttribute("aria-pressed", "true");
  const faces = () => page.locator(".map polygon, .map path").count();
  const followed = await faces();
  await walls.getByRole("button", { name: "A plain box" }).click();
  await expect.poll(faces).toBeLessThan(followed);
  await page.reload();
  await expect(walls.getByRole("button", { name: "A plain box" })).toHaveAttribute("aria-pressed", "true");
});
