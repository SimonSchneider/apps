import { expect, test } from "@playwright/test";
import { connect, listen, program } from "platform/e2e/agents.ts";
import { signIn, synced, unique } from "./helpers.ts";

test("an assistant tidies up a recipe, and the cook sees it", async ({ browser }) => {
  const phone = await signIn(browser, unique("Anna"));
  await phone.goto("/recipes");
  await phone.getByRole("button", { name: "Add" }).click();
  await phone.getByRole("button", { name: "New recipe book" }).click();
  await phone.getByLabel("Name").fill("Weekdays");
  await phone.getByRole("button", { name: "Create book" }).click();
  await phone.getByRole("link", { name: "Write a recipe" }).click();
  await phone.getByLabel("Name").fill("Mashed potatoes");
  await phone.getByLabel(/^Ingredients/).fill("1 kg potatoes > peeled\nabout 1 dl of milk\n50 g butter");
  await phone.getByLabel(/^Steps/).fill("Boil the potatoes.\nMash them with milk and butter.");
  await phone.getByRole("button", { name: "Save recipe" }).click();
  await synced(phone);

  const other = await phone.context().newPage();
  const claude = await program(other);
  await other.goto(claude.path);
  await expect(other.getByText("Claude wants to use Butterbean as Anna")).toBeVisible();
  await expect(other.getByText("It’s a program on this computer")).toBeVisible();
  await other.getByRole("button", { name: "Allow", exact: true }).click();
  const { token, use } = await claude.connected();

  const { recipes: found } = await use("list_recipes", { search: "potatoes" });
  const { recipes } = await use("get_recipes", { ids: [found[0].id] });
  const [potatoes, milk, butter] = recipes[0].ingredients;
  expect(potatoes).toMatchObject({ text: "1 kg potatoes", preparation: "peeled" });
  await phone.getByRole("link", { name: "Cook" }).click();
  await phone.getByRole("button", { name: "Prep", exact: true }).click();
  const list = phone.getByRole("list", { name: "To prepare" }).getByRole("listitem");
  await expect(list).toHaveText([/1 kg potatoes\s*peeled/]);
  await use("update_recipe", {
    id: recipes[0].id,
    version: recipes[0].version,
    tags: ["side dish"],
    ingredients: [{ text: "Mash", heading: true }, { ...potatoes, preparation: "peeled, in large pieces" }, { ...milk, text: "1 dl milk" }, { ...butter, preparation: "diced" }],
  });
  expect((await use("list_ingredients", { search: "milk" })).ingredients).toEqual([{ name: "milk", recipes: 1 }]);
  // Without doing anything on the phone.
  await expect(list).toHaveText([/Mash/, /1 kg potatoes\s*peeled, in large pieces/, /50 g butter\s*diced/]);
  await phone.getByRole("link", { name: "Back" }).click();
  await expect(phone.getByText("side dish")).toBeVisible();
  // The app read the amount of the new line, which cost and shopping need.
  await phone.getByRole("button", { name: "More" }).click();
  await expect(phone.getByRole("region", { name: "Ingredients" })).toContainText("2 dl");

  await phone.goto("/account");
  await phone.getByRole("link", { name: "AI assistants" }).click();
  await phone.getByRole("button", { name: "Remove Claude" }).click();
  await phone.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Remove Claude" })).toBeHidden();
  expect((await other.request.post("/mcp", { headers: { Authorization: `Bearer ${token}` }, data: {} })).status()).toBe(401);
});

test("an assistant adds a recipe with a picture and puts it in the queue", async ({ browser }) => {
  const phone = await signIn(browser, unique("Anna"));
  await phone.goto("/plan");
  await phone.getByRole("button", { name: "Start a meal plan" }).click();
  await phone.getByRole("button", { name: "Create plan" }).click();
  await phone.goto("/recipes");
  await phone.getByRole("button", { name: "Add" }).click();
  await phone.getByRole("button", { name: "New recipe book" }).click();
  await phone.getByLabel("Name").fill("Weekdays");
  await phone.getByRole("button", { name: "Create book" }).click();
  await synced(phone);

  const use = await connect(await phone.context().newPage(), "Claude wants to use Butterbean as Anna");
  const made = await use("create_recipe", {
    title: "Tomato soup",
    source: "https://food.example/soup",
    tags: ["soup"],
    ingredients: [{ text: "Soup", heading: true }, { text: "1 onion", preparation: "chopped" }],
    steps: [{ text: "Fry the onion." }],
  });
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  expect(await use("set_photo", { recipe: made.id, data: pixel })).toEqual({ photo: true });
  expect(await use("add_to_queue", { recipe: made.id })).toMatchObject({ added: true, recipes: [{ title: "Tomato soup" }] });

  await phone.goto("/plan/queue");
  await phone.getByRole("link", { name: /Tomato soup/ }).first().click();
  await expect(phone.getByRole("region", { name: "Ingredients" })).toContainText("1 onion");
  await expect(phone.getByText("soup", { exact: true })).toBeVisible();
  await expect(phone.getByRole("link", { name: "food.example" })).toBeVisible();
  await expect(phone.locator('img[src^="blob:"]').first()).toBeVisible();
  await phone.goto("/plan/queue");
  expect(await use("remove_from_queue", { recipe: made.id })).toMatchObject({ removed: true, recipes: [] });
  await expect(phone.getByRole("link", { name: /Tomato soup/ })).toHaveCount(0);
});

test("whoever isn't signed in does that first, and can say no", async ({ browser }) => {
  const context = await browser.newContext();
  const claude = await program(await context.newPage());
  const page = await signIn(context, unique("Bert"), claude.path);
  await listen(page);
  await expect(page.getByText("Claude wants to use Butterbean as Bert")).toBeVisible();
  await page.getByRole("button", { name: "Don’t allow" }).click();
  await expect(page.getByText("Back in the program")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");

  await page.goto(claude.path.replace("localhost", "evil.example"));
  await expect(page.getByText("This request isn’t valid")).toBeVisible();
});
