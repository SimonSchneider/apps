// Every synced type of the app, for the server and the web app.
//
// The Go server has the same types in internal/schema. A test compares them.
import { bool, define, number, ref, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  household: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  list: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  listItem: {
    fields: {
      name: text(200, { merge: "words" }),
      checked: bool(),
      createdAt: number(),
      /** As people write it: "2", "500 g". */
      quantity: text(100, { merge: "amounts" }),
      note: text(500, { merge: "words" }),
      /** It's only there because of its itemParts, and nobody added it by hand. */
      forRecipes: bool(),
      /** It's not for the stores that its product has. */
      anywhere: bool(),
      /**
       * The offer that people chose to buy it on, as it was then: offers
       * themselves aren't synced. Written together, and "" without one.
       * "2 för 89 kr"
       */
      offerDeal: text(200),
      /** What the store calls it. */
      offerName: text(200),
      /** Its last day, or "" if the store doesn't say. */
      offerTo: text(10),
      offerMember: bool(),
      offerShop: ref(),
    },
  },
  /**
   * Says that an item is for a recipe. Its id is made of both of theirs. The
   * recipe is in another scope, which not everyone who sees the list may see,
   * so its title is kept here too.
   */
  itemRecipe: {
    fields: {
      item: ref(),
      recipe: ref(),
      title: text(200),
    },
  },
  /** What one ingredient added to an item, so that it can be taken off again. */
  itemPart: {
    fields: {
      item: ref(),
      /** The meal it was added for, or the recipe if that wasn't planned. */
      source: ref(),
      ingredient: ref(),
      /** Whose ingredient it is, which may be a part of the one that's cooked. */
      recipe: ref(),
      /** The product as added, before combining with other items. */
      name: text(200),
      quantity: text(100),
      note: text(),
    },
  },

  // The types below are in a list's scope too. web/src/lists.ts reads and
  // writes them, and explains how they fit together.

  /** A place to buy things. The app calls it a store. */
  shop: {
    fields: {
      name: text(100),
      /** "hemkop", "coop", "lidl", "ica" or "". */
      chain: text(50),
      /** Which of the chain's stores, by the chain's id for it. */
      branch: text(50),
      position: number(),
    },
  },
  category: {
    fields: {
      /** "" means the built-in name. */
      name: text(100),
      position: number(),
      hidden: bool(),
    },
  },
  /** Where a category comes in one shop, if not in the list's usual order. */
  aisle: {
    fields: {
      shop: ref(),
      category: ref(),
      position: number(),
    },
  },
  /** What a list remembers about everything of one name. */
  product: {
    fields: {
      name: text(200),
      /** Null means guess from the name. */
      category: ref(),
      /** When someone chose that, also if they chose to guess. */
      categoryAt: number(),
      boughtAt: number(),
      /** A name that says better what it is, if someone chose one. */
      sameAs: text(200),
    },
  },
  /**
   * Says that a product is bought in a shop. Without any, it's bought anywhere.
   * So is an item that says so itself.
   */
  productShop: {
    fields: {
      product: ref(),
      shop: ref(),
    },
  },

  /** A recipe book, holding everything about its recipes. */
  book: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  recipe: {
    fields: {
      title: text(200, { merge: "words" }),
      servings: number({ merge: "keep" }),
      /** What servings counts, such as "buns"; "" means servings. */
      servingsUnit: text(100, { merge: "keep" }),
      prepMinutes: number({ merge: "keep" }),
      cookMinutes: number({ merge: "keep" }),
      notes: text(10000, { merge: "prose" }),
      /** As stated by the source. */
      nutrition: text(2000),
      sourceName: text(200),
      sourceUrl: text(2000),
      /** Where the source has its photo. */
      photoUrl: text(2000),
      /** Id of our own copy, see docs/architecture.md. */
      photo: text(64),
      /** Recognizes a recipe that is imported again. */
      importId: text(100),
      createdAt: number(),
    },
  },
  /**
   * One line of a recipe's ingredients. The text is what people write and
   * see. The rest is worked out from it by web/src/recipes/ingredient.ts and
   * always written together with it. The server can't do that, so when it
   * changes the text it clears them, and the app reads the text instead.
   */
  ingredient: {
    partOf: "recipe",
    fields: {
      recipe: ref(),
      position: number(),
      text: text(500, { merge: "words" }),
      /** Names the group of ingredients that follows. */
      heading: bool(),
      quantity: number({ from: "text" }),
      /** The end of a range such as 2-3. */
      quantityMax: number({ from: "text" }),
      unit: text(20, { from: "text" }),
      name: text(200, { from: "text" }),
      note: text(500, { from: "text" }),
      /** What to do with it before cooking, "finely chopped", if the text doesn't say. */
      preparation: text(200, { merge: "words" }),
    },
  },
  step: {
    partOf: "recipe",
    fields: {
      recipe: ref(),
      position: number(),
      text: text(5000, { merge: "words" }),
      heading: bool(),
    },
  },
  /**
   * Another recipe that a recipe uses as one of its parts, such as the pastry
   * of a pie. web/src/recipes/subrecipes.ts puts the two together. It may be
   * in a book that not everyone sees, so the title is copied.
   */
  subrecipe: {
    fields: {
      recipe: ref(),
      uses: ref(),
      title: text(200),
      /** How often to make it for the recipe as written, null means once. */
      batches: number(),
      position: number(),
    },
  },
  recipeTag: {
    fields: {
      recipe: ref(),
      name: text(50),
    },
  },
  /**
   * One person's opinion of a recipe. Its id is made of the recipe's and the
   * user's, so that nobody has two.
   */
  rating: {
    fields: {
      recipe: ref(),
      user: text(64),
      /** 1 to 5, null when taken back. */
      stars: number(),
    },
  },
  /**
   * What an ingredient usually costs, for estimating what recipes cost. Its
   * id is made of the name, so that a book has one price for each.
   */
  price: {
    fields: {
      name: text(200),
      kronor: number(),
      /** How much one gets for it, such as 500 g. */
      quantity: number(),
      unit: text(20),
    },
  },

  /**
   * A meal plan: a calendar and a queue. web/src/plan.ts reads and writes
   * what's in it. Recipes are in other scopes, which not everyone who sees
   * the plan may see, so their titles are kept here too.
   */
  plan: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  /**
   * Something to eat on a day. Those of past days are the record of what
   * was cooked.
   */
  meal: {
    fields: {
      /** "2026-12-24", the same day in every time zone. */
      date: text(10),
      /** "breakfast", "lunch", "dinner", "snack" or "". */
      slot: text(20),
      /** Null for the likes of "Leftovers". */
      recipe: ref(),
      title: text(200, { merge: "words" }),
      /** Null means as many as the recipe makes. */
      servings: number({ merge: "keep" }),
      note: text(500, { merge: "prose" }),
      createdAt: number(),
      /** When its ingredients went on a shopping list. */
      shoppedAt: number(),
    },
  },
  /**
   * A recipe to cook some time. Its id is made of the recipe's, so that a
   * recipe is in the queue once, whoever put it there.
   */
  queued: {
    fields: {
      recipe: ref(),
      title: text(200),
      addedAt: number(),
    },
  },
  /**
   * What a person answered when the plan suggested a recipe. Its id is made
   * of the user's and the recipe's. web/src/suggest.ts explains the use.
   */
  swipe: {
    fields: {
      recipe: ref(),
      user: text(64),
      /** How many times, ever. */
      yes: number(),
      /** How many times, ever. */
      no: number(),
      /** How many times no since the last yes. */
      passes: number(),
      /** When they answered last. */
      at: number(),
    },
  },
  /**
   * A book or a tag whose recipes the plan never suggests. Its id is made of
   * which one it is.
   */
  leftOut: {
    fields: {
      book: ref(),
      /** In lower case, or "" for a book. */
      tag: text(50),
    },
  },

  /** Holds the rules below that apply to one person only. Nobody shares it. */
  tastes: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  /**
   * An ingredient that's always skipped or replaced, for everyone in the
   * household it's in, or for one person. Its id is made of the ingredient's
   * name. web/src/recipes/rules.ts explains the use.
   */
  ingredientRule: {
    fields: {
      /** "cilantro", or "1 chili" to convert amounts. */
      ingredient: text(200),
      /** "1 tsp sambal oelek", or "" to skip it. */
      replacement: text(200),
    },
  },
  /**
   * Something people have at home, so that they needn't buy it for a recipe.
   * There's no amount. It's in the same places as the rules above, and its id
   * is made of the name. web/src/recipes/home.ts explains the use.
   */
  atHome: {
    fields: {
      name: text(200),
      /** A staple, such as flour, and not just what's there now. */
      always: bool(),
      addedAt: number(),
    },
  },
  /**
   * An ingredient that people don't want suggested as something at home. It's
   * in the same places, and its id is made of the name and of always.
   */
  homeSkip: {
    fields: {
      name: text(200),
      /** Not as a staple, rather than not as what's there now. */
      always: bool(),
      at: number(),
    },
  },
  /**
   * The category that everything of a name has on every list. It's in the same
   * places, and its id is made of the name. Lists have categories of their
   * own, so this says which one it is by what they have in common.
   * web/src/lists.ts explains the use.
   */
  ingredientCategory: {
    fields: {
      name: text(200),
      /** Key of a built-in one, or "other". */
      category: text(20),
      /** Or the name of one that people added. Without either, guess. */
      categoryName: text(100),
      /** When someone chose that. */
      at: number(),
    },
  },

  /**
   * What someone wrote and someone else overwrote without having seen it, for
   * people to choose from. The server makes these, in the same scope.
   */
  overwritten: {
    fields: {
      /** What it shows with: a recipe, item or meal. */
      about: ref(),
      /** Whose field it was, such as an ingredient. */
      entity: ref(),
      /** The type of that. */
      kind: text(50),
      /** Its name. */
      field: text(50),
      /** Numbers too, as text. */
      value: text(10000),
      at: number(),
    },
  },
});

export type Types = TypesOf<typeof schema.declared>;
type Roots = RootsOf<typeof schema.declared>;
export type TypeName = keyof Types;
export type RootTypeName = keyof Roots;

declare module "platform/schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends Roots {}
}

export const { defaults, maxLength, partOf } = schema;
