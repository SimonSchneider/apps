// Phones, down to the smallest, with names as long as people make them: no
// screen is wider than the window, and a title that doesn't fit takes a second
// line instead of ending in three dots.
import { expect, test, type Page } from "@playwright/test";
import { signIn, synced, unique } from "./helpers.ts";

const LIST = "Weekly groceries and everything for the house";
const ITEM = "Extra mature farmhouse cheddar from the cheese counter, the one with the black wax rind";
const BOOK = "Grandmother Ingeborg's handwritten baking";
const RECIPE = "Grandmother Ingeborg's slow-cooked Sunday beef stew with root vegetables and juniper berries";
const HOUSEHOLD = "The Lindqvist-Österberg family at Plommonvägen";

/**
 * What reaches past the right edge of the window, which is also what would be
 * cut off. Rows that scroll sideways by themselves, such as the stores, may.
 */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (e: Element | null): boolean => !!e && e !== document.body && (/auto|scroll|hidden/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
    const past = [...document.querySelectorAll("body *")].filter((e) => {
      const box = e.getBoundingClientRect();
      return box.width > 0 && box.right > width + 1 && !scrolls(e.parentElement);
    });
    return [document.documentElement.scrollWidth - width, ...past.map((e) => `${e.tagName} ${e.textContent!.slice(0, 40)}`)];
  });

/** Whether the screen's title is shown whole, on one line or two. */
const titleFits = (page: Page) =>
  page
    .getByRole("banner")
    .getByRole("heading", { level: 1 })
    .evaluate((h) => h.scrollWidth <= h.clientWidth + 1 && h.scrollHeight <= h.clientHeight + 1);

for (const width of [320, 360, 412]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 700 } });

    test("no screen is wider than the window, with long names", async ({ browser }) => {
      const context = await browser.newContext();
      const page = await signIn(context, unique("Anna"));
      const seen: string[] = [];
      /** Checks the screen that's open. Its title is shown whole unless it's a name of any length. */
      const fits = async (name: string, title: "whole" | "cut" | "none" = "whole") => {
        expect(await tooWide(page), name).toEqual([0]);
        if (title === "whole") expect(await titleFits(page), `the title of ${name}`).toBe(true);
        seen.push(name);
      };
      const back = () => page.getByRole("link", { name: "Back" }).click();
      const close = async () => {
        await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
        await expect(page.getByRole("dialog")).toBeHidden();
      };

      // A household, so that lists and books say whose they are.
      await page.goto("/households");
      await fits("households, empty");
      await page.getByRole("button", { name: "New household" }).click();
      await page.getByLabel("Name").fill(HOUSEHOLD);
      await fits("new household");
      await page.getByRole("button", { name: "Create household" }).click();
      await expect(page.getByRole("heading", { name: HOUSEHOLD })).toBeVisible();
      await fits("household", "cut");
      await page.getByRole("button", { name: "Invite someone" }).click();
      await expect(page.getByLabel("Invitation link")).toBeVisible();
      await fits("household, inviting", "cut");
      await page.goto("/households");
      await expect(page.getByRole("link", { name: new RegExp(HOUSEHOLD) })).toBeVisible();
      await fits("households");

      // A list with stores.
      await page.goto("/");
      await page.getByRole("button", { name: "New list" }).click();
      await page.getByLabel("Name").fill(LIST);
      await fits("new list");
      await page.getByRole("button", { name: "Create list" }).click();
      const add = page.getByLabel("Add an item");
      for (const item of [ITEM, "2 l Mjölk", "Rödlök"]) {
        await add.fill(item);
        await add.press("Enter");
      }
      await expect(page.getByRole("checkbox")).toHaveCount(3);
      await fits("list", "cut");
      await page.getByRole("link", { name: "Add your stores" }).click();
      await page.getByRole("button", { name: "Hemköp" }).click();
      await page.getByRole("button", { name: "Coop" }).click();
      await page.getByLabel("Add another store").fill("Saturday farmers' market at the old square");
      await page.getByLabel("Add another store").press("Enter");
      await expect(page.getByRole("link", { name: /Saturday farmers/ })).toBeVisible();
      await fits("stores");
      await page.getByRole("link", { name: /Saturday farmers/ }).click();
      await expect(page.getByRole("heading", { name: "In the order you walk through it" })).toBeVisible();
      await fits("store", "cut");
      await back();
      await back();
      await expect(page.getByRole("group", { name: "Store" })).toBeVisible();
      await fits("list with stores", "cut");
      // One tap marks an item, and the bar about it comes up.
      await page.getByText(ITEM).tap();
      await expect(page.getByRole("button", { name: "Cross off" })).toBeVisible();
      await fits("list, marked", "cut");
      await page.getByRole("region", { name: /selected$/ }).getByRole("button", { name: "Edit" }).tap();
      await expect(page.getByRole("dialog")).toBeVisible();
      await fits("item", "none");
      await close();
      await page.getByRole("link", { name: "Sharing and settings" }).click();
      await expect(page.getByRole("heading", { name: "List settings" })).toBeVisible();
      await fits("list settings");
      await page.getByRole("link", { name: /Categories/ }).click();
      await fits("categories");
      await page.goto("/");
      await expect(page.getByRole("link", { name: new RegExp(LIST) })).toBeVisible();
      await fits("lists");

      // A book and two recipes, one without a photo and with a name that goes on.
      await page.goto("/recipes");
      await fits("recipes, empty");
      await page.getByRole("button", { name: "Add" }).click();
      await page.getByRole("button", { name: "New recipe book" }).click();
      await page.getByLabel("Name").fill(BOOK);
      await page.getByRole("button", { name: "Create book" }).click();
      await expect(page.getByRole("heading", { name: BOOK })).toBeVisible();
      await fits("book, empty", "cut");
      for (const title of [RECIPE, "Tacos"]) {
        await page.goto("/recipes/new");
        await page.getByLabel("Name").fill(title);
        await page.getByLabel("Makes").fill("12 large servings");
        await page.getByLabel(/^Ingredients/).fill("# For the stew\n1,2 kg beef chuck > cut in large pieces\n1 celeriac (about 500 g), peeled and cut in 2 cm pieces, or the same weight of swede\n7 dl red wine");
        await page.getByLabel(/^Steps/).fill("Brown the beef in a large pot for 10 minutes.\nAdd everything else and leave it in the oven at 150°C for 180 minutes.");
        await page.getByLabel(/^Tags/).fill("Stew, Weekend, Slow, Freezes well, Autumn");
        if (title === RECIPE) await fits("new recipe");
        await page.getByRole("button", { name: "Save recipe" }).click();
        await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
        await synced(page);
      }
      const recipe = async () => {
        await page.goto("/recipes");
        await page.getByRole("link", { name: new RegExp(RECIPE) }).click();
        await expect(page.getByRole("heading", { name: RECIPE, level: 1 })).toBeVisible();
      };
      await page.goto("/recipes");
      await fits("recipes");
      await page.getByRole("link", { name: BOOK, exact: true }).click();
      await fits("book", "cut");
      await recipe();
      await fits("recipe", "none");
      await page.getByRole("button", { name: /^1,2 kg beef chuck/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await fits("ingredient", "none");
      await close();
      await page.getByRole("button", { name: "Add to a shopping list" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await fits("shopping", "none");
      await close();
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(page.getByRole("heading", { name: "Edit recipe" })).toBeVisible();
      await fits("edit recipe");
      await back();
      await page.getByRole("link", { name: "Cook" }).click();
      await fits("cooking", "cut");
      await page.goto("/recipes/import");
      await fits("import");
      await page.goto("/recipes/anylist");
      await fits("import from AnyList");

      // The plan, its queue and swipe mode.
      await page.goto("/plan");
      await fits("plan, empty");
      await page.getByRole("button", { name: "Start a meal plan" }).click();
      await page.getByRole("button", { name: "Create plan" }).click();
      await page.getByRole("button", { name: /^Add to/ }).first().click();
      await page.getByLabel("What to eat").fill("e");
      await fits("a day's sheet", "none");
      await page.getByRole("list", { name: "Recipes" }).getByRole("button", { name: new RegExp(RECIPE) }).click();
      await page.getByRole("button", { name: /^Add to/ }).first().click();
      await page.getByLabel("What to eat").fill("Dinner at the neighbours', bring dessert and the big salad bowl");
      await page.getByLabel("What to eat").press("Enter");
      await expect(page.getByRole("dialog")).toBeHidden();
      await fits("plan");
      await page.getByRole("link", { name: "Queue" }).click();
      await page.getByRole("button", { name: "Add recipes" }).click();
      await page.getByRole("dialog").getByRole("button", { name: new RegExp(RECIPE) }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Tacos" }).click();
      await page.getByRole("button", { name: "Done" }).click();
      await expect(page.getByRole("list", { name: "Queue" }).getByRole("listitem")).toHaveCount(2);
      await fits("queue");
      await page.getByRole("link", { name: "Swipe" }).click();
      await expect(page.getByLabel("Recipes from")).toBeVisible();
      await fits("swipe", "none");
      // What's chosen can be read, and the buttons don't lie on each other.
      const boxes = async (...names: string[]) => Promise.all(names.map(async (name) => (await page.getByRole("banner").getByLabel(name).boundingBox())!));
      const [from, out, over] = await boxes("Recipes from", "What to leave out", "Start over");
      expect(from!.width).toBeGreaterThanOrEqual(160);
      expect(out!.x + out!.width <= over!.x || out!.y >= over!.y + over!.height).toBe(true);

      await page.goto("/account/ingredients");
      await fits("ingredients");
      await page.goto("/account");
      await fits("account");
      await page.goto("/account/move");
      await fits("export and import");
      expect(seen.length).toBeGreaterThan(30);
    });

    test("a recipe's servings stay in the window, beside the heading or below it", async ({ browser }) => {
      const page = await signIn(await browser.newContext(), unique("Anna"));
      await page.goto("/recipes");
      await page.getByRole("button", { name: "Add" }).click();
      await page.getByRole("button", { name: "New recipe book" }).click();
      await page.getByLabel("Name").fill("Weekdays");
      await page.getByRole("button", { name: "Create book" }).click();
      await page.getByRole("link", { name: "Write a recipe" }).click();
      await page.getByLabel("Name").fill("Soup");
      await page.getByLabel("Makes").fill("6 servings");
      await page.getByLabel(/^Ingredients/).fill("3 dl lentils");
      await page.getByRole("button", { name: "Save recipe" }).click();
      const ingredients = page.getByRole("region", { name: "Ingredients" });
      const more = ingredients.getByRole("button", { name: "More" });
      await expect(more).toBeInViewport({ ratio: 1 });
      await expect(ingredients.getByRole("status")).toHaveText("6 servings");
      // Nothing of it breaks: the heading is one line, and so is the count.
      const lines = (name: string) => ingredients.getByText(name, { exact: true }).evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
      expect(await lines("Ingredients")).toBe(1);
      expect(await lines("6 servings")).toBe(1);
      expect(await tooWide(page)).toEqual([0]);
    });
  });
}
