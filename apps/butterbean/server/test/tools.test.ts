import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fields, Op } from "../../../../web/platform/sync/protocol.ts";
import { acceptInvite, createInvite } from "../../../../server/sharing.ts";
import { Person, start } from "../../../../server/testing.ts";
import { VIEWER } from "../../../../server/store.ts";
import { app } from "../app.ts";

interface Line {
  id: string;
  text: string;
  heading?: boolean;
  preparation?: string;
}

interface Recipe {
  id: string;
  version: string;
  title: string;
  servings?: number;
  tags: string[];
  subrecipes?: { recipe: string; title: string; batches: number }[];
  ingredients: Line[];
  steps: Line[];
}

interface Ingredients {
  ingredients: { name: string; recipes: number; category?: string }[];
  categories: string[];
  households: unknown[];
}

const [BOOK, STEW, ONION, SALT, STEP] = ["book-book-1", "stew-stew-1", "onion-onion", "salt-salt-1", "step-step-1"];

/** Someone with a book that has a recipe. */
async function cook() {
  const server = start(app, { OFFERS: "off" });
  const person = (name: string) => new Person(app, server, name);
  const anna = person("Anna");
  const add = (type: string, id: string, fields: Fields): Op => anna.write(type, BOOK, id, fields);
  await anna.sync(
    add("book", BOOK, { name: "Weekdays" }),
    add("recipe", STEW, { title: "stew", servings: 4 }),
    add("ingredient", ONION, { recipe: STEW, position: 0, text: "1 onion", quantity: 1, name: "onion" }),
    add("ingredient", SALT, { recipe: STEW, position: 1, text: "salt", name: "salt" }),
    add("step", STEP, { recipe: STEW, position: 0, text: "Fry." }),
    add("recipeTag", "tag-tag-tag", { recipe: STEW, name: "Weekday" }),
  );
  const read = async (who = anna, id = STEW) => (await who.use<{ recipes: Recipe[] }>("get_recipes", { ids: [id] })).recipes[0]!;
  const update = async (change: object, id = STEW) => anna.use<Recipe>("update_recipe", { id, version: (await read(anna, id)).version, ...change });
  const field = async (id: string, name: string) => (await anna.sync()).changes.find((e) => e.id === id)!.fields[name];
  return { server, person, anna, add, read, update, field };
}

const texts = (lines: Line[]) => lines.map((l) => l.text);

test("an agent changes a recipe", async () => {
  const { server, person, anna, read, update, field } = await cook();
  const bert = person("Bert");
  acceptInvite(server.store, bert.id, createInvite(server.store, anna.id, BOOK!, VIEWER));
  const { version } = await read();
  const change = {
    title: "Onion stew",
    servings: 0,
    tags: ["weekday", "Swedish", "swedish"],
    ingredients: [{ text: "Base", heading: true }, { id: SALT, text: "salt" }, { text: "2 dl  cream\n" }, { id: ONION, text: "1 yellow onion", preparation: "chopped" }],
  };
  const after = await update(change);
  assert.deepEqual(texts(after.ingredients), ["Base", "salt", "2 dl cream", "1 yellow onion"]);
  assert.deepEqual([after.title, after.servings, after.tags.sort(), after.steps.length], ["Onion stew", undefined, ["Swedish", "weekday"], 1]);
  assert.notEqual(after.version, version);
  assert.deepEqual(await read(), after);
  assert.equal(await field(ONION!, "preparation"), "chopped");
  assert.equal(await field(ONION!, "name"), "yellow onion");
  assert.equal(await field(SALT!, "name"), "salt");
  await assert.rejects(anna.use("update_recipe", { id: STEW, version, ...change }), /Read it again/);

  // What's left out goes, and what isn't mentioned stays.
  const less = await update({ ingredients: [{ id: ONION, text: "1 yellow onion" }] });
  assert.deepEqual([less.ingredients, less.tags.length], [[{ id: ONION, text: "1 yellow onion", preparation: "chopped" }], 2]);

  const mine = { id: STEW, version: less.version, title: "Mine" };
  await assert.rejects(bert.use("update_recipe", mine), /only read this/);
  await assert.rejects(person("Eve").use("update_recipe", mine), /no such recipe/);
  await assert.rejects(anna.use("update_recipe", { ...mine, titel: "x" }), /titel/);
});

test("a change that says what's there already saves nothing", async () => {
  const { anna, read, update } = await cook();
  const seq = async () => Math.max(...(await anna.sync()).scopes.map((s) => s.cursor));
  const [before, { title, tags, ingredients, steps, version }] = [await seq(), await read()];
  assert.equal((await update({ title, tags, ingredients, steps })).version, version);
  assert.equal(await seq(), before);
});

test("a recipe is made with others", async () => {
  const { person, anna, add, update } = await cook();
  const [pastry, butter, secret] = ["pastry-past-1", "butter-butt-1", "secret-secr-1"];
  await anna.sync(add("recipe", pastry, { title: "Pastry" }), add("recipe", butter, { title: "Butter" }));
  const eve = person("Eve");
  await eve.sync(
    eve.write("book", "eves-book-1", "eves-book-1", { name: "E" }),
    eve.write("recipe", "eves-book-1", secret, { title: "Secret" }),
    // Anyone can write this, but it isn't part of Anna's recipe.
    eve.write("subrecipe", "eves-book-1", "eves-link-1", { recipe: STEW!, uses: secret }),
  );
  const link = (recipe: string, ...subrecipes: { recipe: string; batches?: number }[]) => update({ subrecipes }, recipe);
  const made = ({ subrecipes = [] }: Recipe) => subrecipes.map((s) => [s.title, s.batches]);

  const after = await link(STEW!, { recipe: pastry, batches: 1.5 }, { recipe: butter });
  assert.deepEqual([made(after), after.ingredients.length], [[["Pastry", 1.5], ["Butter", 1]], 2]);
  // What isn't said stays, and so does everything if nothing is.
  assert.deepEqual(made(await link(STEW!, { recipe: butter }, { recipe: pastry })), [["Butter", 1], ["Pastry", 1.5]]);
  assert.deepEqual(made(await update({ title: "Pie" })), [["Butter", 1], ["Pastry", 1.5]]);

  await assert.rejects(link(STEW!, { recipe: STEW! }), /with itself/);
  await assert.rejects(link(STEW!, { recipe: pastry }, { recipe: pastry }), /there twice/);
  await assert.rejects(link(STEW!, { recipe: pastry, batches: 0 }), /more than 0/);
  await assert.rejects(link(STEW!, { recipe: secret }), /can't see it/);
  await assert.rejects(link(STEW!, { recipe: ONION! }), /no recipe/);
  await link(pastry, { recipe: butter });
  await assert.rejects(link(butter, { recipe: STEW! }), /with itself/); // it's made with pastry, and that with butter
  assert.deepEqual(made(await link(STEW!)), []);
  await link(butter, { recipe: STEW! });
});

test("a recipe is changed as a whole, or not at all", async () => {
  const { read, update } = await cook();
  const before = await read();
  for (const [ingredients, problem] of [
    [[{ id: STEP, text: "Fry." }], /has no ingredient/],
    [[{ id: SALT, text: "salt" }, { id: SALT, text: "salt" }], /there twice/],
    [[{ text: " " }], /no text/],
    [[], /remove every/],
  ] as const) {
    await assert.rejects(update({ title: "New", ingredients }), problem);
  }
  await assert.rejects(update({ title: " " }), /needs a title/);
  assert.deepEqual(await read(), before);
});

test("agents win over earlier edits of a fast clock", async () => {
  const { anna, add, read } = await cook();
  await anna.sync({ ...add("ingredient", ONION!, { preparation: "sliced" }), stamp: `${(Date.now() + 30_000).toString(16).padStart(12, "0")}0000-fastfast` });
  const prepare = (ingredient: string, preparation: string) => anna.use("set_preparations", { recipe: STEW, preparations: [{ ingredient, preparation }] });
  assert.deepEqual(await prepare(ONION!, " finely  chopped "), { saved: 1 });
  assert.equal((await read()).ingredients[0]!.preparation, "finely chopped");
  await assert.rejects(prepare(STEP!, "chopped"), /isn't one of/);
  await assert.rejects(prepare(ONION!, "  "), /empty string/);
  await prepare(ONION!, "");
  assert.equal((await read()).ingredients[0]!.preparation, undefined);
});

test("an offline edit that meets an agent's is kept", async () => {
  const { anna, add, update } = await cook();
  const offline = { ...add("ingredient", ONION!, { text: "2 onion" }), was: { text: "1 onion" } };
  await new Promise((done) => setTimeout(done, 2));
  await update({ ingredients: [{ id: ONION, text: "1 onion, chopped" }, { id: SALT, text: "salt" }] });
  const { changes } = await anna.sync(offline);
  assert.deepEqual(changes.filter((e) => e.type === "overwritten").map((e) => e.fields["value"]), ["2 onion"]);
});

test("nobody can add to a recipe from outside", async () => {
  const { person, anna, read } = await cook();
  const eve = person("Eve");
  await eve.sync(eve.write("book", "eves-book-1", "eves-book-1", { name: "E" }), eve.write("ingredient", "eves-book-1", "eves-line-1", { recipe: STEW!, text: "poison" }));
  assert.equal((await read()).ingredients.length, 2);
  assert.deepEqual(await eve.use("get_recipes", { ids: [STEW] }), { recipes: [], not_found: [STEW] });
  assert.deepEqual(await eve.use("list_recipes"), { total: 0, recipes: [], tags: {} });
  const list = await anna.use<{ recipes: unknown[]; tags: unknown }>("list_recipes", { search: "STEW week", without: "preparation" });
  assert.deepEqual(list, { total: 1, recipes: [{ id: STEW, title: "stew", book: "Weekdays", tags: ["Weekday"], ingredients: 2, prepared: 0 }], tags: { Weekday: 1 } });
  for (const none of [{ search: "pie" }, { tag: "week" }, { book: "Sundays" }, { without: "tags" }, { offset: 1 }]) {
    assert.equal((await anna.use<{ recipes: unknown[] }>("list_recipes", none)).recipes.length, 0, JSON.stringify(none));
  }
});

test("an agent chooses categories", async () => {
  const { anna, add, field } = await cook();
  const choose = (category: string, household?: string) => anna.use("set_ingredient_categories", { choices: [{ name: "Gul  lök", category }], ...(household && { household }) });
  // Without a household, it's for Anna alone.
  await choose("frozen");
  await assert.rejects(choose("nonsense"), /no category/);
  const [home, list] = ["home-home-1", "list-list-1"];
  await anna.sync(anna.write("household", home, home, { name: "Home" }), anna.write("list", list, list, { name: "Food" }), anna.write("category", list, "own-category", { name: "Garden" }));
  await choose("produce");
  await choose("Garden");
  const id = `${home}-g-tyczwezcd0`; // as it has been for everyone's choices so far
  assert.deepEqual([await field(id, "category"), await field(id, "categoryName")], ["", "Garden"]);
  await assert.rejects(choose("produce", "other-household"), /no household/);

  await anna.sync(add("ingredient", "onion-two-2", { recipe: STEW!, text: "1 gul lök", name: "gul lök" }));
  const all = () => anna.use<Ingredients>("list_ingredients", { search: "LÖK" });
  const found = await all();
  assert.deepEqual(found.ingredients, [{ name: "gul lök", recipes: 1, category: "Garden" }]);
  assert.ok(found.categories.includes("Garden") && found.categories.includes("other"));
  assert.equal(found.households.length, 1);
  await choose("");
  assert.deepEqual((await all()).ingredients, [{ name: "gul lök", recipes: 1 }]);
});

test("ingredients go by their names", async () => {
  const { anna, update } = await cook();
  await update({ ingredients: [{ id: ONION, text: "300 g flour" }, { id: SALT, text: "salt" }, { text: "1 cup flour, sifted" }] });
  const check = async (category?: string) => {
    const { ingredients } = await anna.use<Ingredients>("list_ingredients");
    assert.deepEqual(ingredients, [{ name: "flour", recipes: 1, ...(category && { category }) }, { name: "salt", recipes: 1 }]);
  };
  await check();
  // A choice from an older version may have the quantity in its name.
  await anna.sync(anna.write("tastes", "tastes-001", "tastes-001", { name: "Only me" }), anna.write("ingredientCategory", "tastes-001", "choice-001", { name: "300 g flour", category: "baking", at: 1 }));
  await check("baking");
  await anna.use("set_ingredient_categories", { choices: [{ name: "flour", category: "other" }] });
  await check("other");
});

test("the tools keep their names, as agents may have rules that say them", () => {
  const names = ["list_recipes", "get_recipes", "update_recipe", "set_preparations", "list_ingredients", "set_ingredient_categories"];
  assert.deepEqual(app.tools!.list.map((t) => t.name), names);
});
