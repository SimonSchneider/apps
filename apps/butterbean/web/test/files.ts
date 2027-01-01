// What tests/app needs to know about Butterbean's files.
import type { Store } from "platform/sync/store.ts";
import type { FilesTest } from "../../../../tests/app/files.ts";
import { addItem, addShop, categories, chooseCategory, chooseShops, moveCategory } from "../src/lists.ts";
import { addMeal, enqueue, swipeId } from "../src/plan.ts";
import { createRecipe, rate } from "../src/recipes/recipes.ts";
import { savePrice } from "../src/recipes/cost.ts";
import { addAtHome, skipAtHome } from "../src/recipes/home.ts";
import { saveRule } from "../src/recipes/rules.ts";
import { linkSubrecipe } from "../src/recipes/subrecipes.ts";
import { answer, leaveOut } from "../src/suggest.ts";
import { exportFile, importFile, readExport, transferable } from "../src/transfer.ts";

const MAGIC = "Butterbean export 1 ";
// Photos have tests of their own.
const photos = { read: async () => undefined, restore: async () => {} };

export const files: FilesTest = {
  examples(store: Store) {
    const home = store.createRoot("household", { name: "Home" });
    const list = store.createRoot("list", { name: "Food" }, home);
    const [coop, lidl] = [addShop(store, list, "Coop"), addShop(store, list, "Lidl")];
    addItem(store, list, { name: "Oat Milk", quantity: "2" });
    chooseShops(store, list, "Oat Milk", [lidl]);
    chooseCategory(store, list, "Oat Milk", categories(store, list)[3]!.id);
    moveCategory(store, list, 5, 0, coop);
    store.create("category", list, { name: "Candy", position: 20 });

    const book = store.createRoot("book", { name: "Weekdays" }, home);
    const recipe = (title: string) =>
      store.get("recipe", createRecipe(store, book, { fields: { title }, ingredients: [{ text: "2 dl beans", heading: false }], steps: [{ text: "Cook.", heading: false }], tags: ["easy"] }))!;
    const [stew, soup] = [recipe("Stew"), recipe("Soup")];
    linkSubrecipe(store, stew, soup);
    rate(store, stew, store.userId, 5);
    savePrice(store, book, { name: "beans", kronor: 10, quantity: 500, unit: "g" });
    const ingredient = store.all("ingredient", book).find((i) => i.recipe === stew.id)!.id;
    addItem(store, list, { name: "Beans" }, { source: stew.id, ingredient, recipe: stew });

    const plan = store.createRoot("plan", { name: "Meals" }, home);
    addMeal(store, plan, "2027-01-01", { recipe: stew });
    enqueue(store, plan, soup);
    answer(store, plan, stew, false);
    store.update(store.get("swipe", swipeId(plan, store.userId, stew.id))!, { yes: 2, at: 1 });
    leaveOut(store, plan, { book }, true);
    leaveOut(store, plan, { tag: "easy" }, true);
    for (const scope of [home, ""]) {
      saveRule(store, scope, { ingredient: "onion", replacement: "leek" });
      addAtHome(store, scope, ["flour"], true);
      skipAtHome(store, scope, ["salt"], true);
    }
  },
  async save(store) {
    const text = await (await exportFile(store, photos, transferable(store).map((r) => r.id))).file.text();
    return text.slice(text.indexOf("\n") + 1);
  },
  async open(store, text) {
    const file = await readExport(new Blob([`${MAGIC}${new Blob([text]).size}\n${text}`]));
    await importFile(store, photos, file, file.entities.filter((e) => e.id === e.scope).map((e) => e.id));
  },
  // The server makes these, about what is decided soon.
  leftOut: ["overwritten"],
};
