// Package schema declares every synced entity type.
//
// This is the only place a type is declared. The server validates writes
// against it, and `make generate` turns it into web/src/schema.gen.ts for the
// web app. See docs/adding-an-entity.md.
package schema

// What types are made of: Set, Field, String and so on.
import . "github.com/simonschneider/apps/internal/platform/schema"

// Types lists every synced type. Fields and types may be added freely, but
// never renamed, removed or given another kind: devices can hold old edits.
var Types = Set{
	{Name: HouseholdType, Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
	}},
	{Name: "list", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
	}},
	{Name: "listItem", Fields: []Field{
		{Name: "name", Kind: String, Max: 200, Merge: Words},
		{Name: "checked", Kind: Bool},
		{Name: "createdAt", Kind: Number},
		{Name: "quantity", Kind: String, Max: 100, Merge: Amounts}, // as people write it: "2", "500 g"
		{Name: "note", Kind: String, Merge: Words},
		{Name: "forRecipes", Kind: Bool}, // it's only there because of its itemParts, and nobody added it by hand
		{Name: "anywhere", Kind: Bool},   // it's not for the stores that its product has
		// The offer that people chose to buy it on, as it was then: offers
		// themselves aren't synced. Written together, and "" without one.
		{Name: "offerDeal", Kind: String, Max: 200}, // "2 för 89 kr"
		{Name: "offerName", Kind: String, Max: 200}, // what the store calls it
		{Name: "offerTo", Kind: String, Max: 10},    // its last day, or "" if the store doesn't say
		{Name: "offerMember", Kind: Bool},
		{Name: "offerShop", Kind: Ref},
	}},
	// Says that an item is for a recipe. Its id is made of both of theirs. The
	// recipe is in another scope, which not everyone who sees the list may see,
	// so its title is kept here too.
	{Name: "itemRecipe", Fields: []Field{
		{Name: "item", Kind: Ref},
		{Name: "recipe", Kind: Ref},
		{Name: "title", Kind: String, Max: 200},
	}},
	// What one ingredient added to an item, so that it can be taken off again.
	{Name: "itemPart", Fields: []Field{
		{Name: "item", Kind: Ref},
		{Name: "source", Kind: Ref}, // the meal it was added for, or the recipe if that wasn't planned
		{Name: "ingredient", Kind: Ref},
		{Name: "recipe", Kind: Ref},            // whose ingredient it is, which may be a part of the one that's cooked
		{Name: "name", Kind: String, Max: 200}, // the product as added, before combining with other items
		{Name: "quantity", Kind: String, Max: 100},
		{Name: "note", Kind: String},
	}},

	// The types below are in a list's scope too. web/src/lists.ts reads and
	// writes them, and explains how they fit together.

	// A place to buy things. The app calls it a store.
	{Name: "shop", Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
		{Name: "chain", Kind: String, Max: 50},  // "hemkop", "coop", "lidl", "ica" or ""
		{Name: "branch", Kind: String, Max: 50}, // which of the chain's stores, by the chain's id for it
		{Name: "position", Kind: Number},
	}},
	{Name: "category", Fields: []Field{
		{Name: "name", Kind: String, Max: 100}, // "" means the built-in name
		{Name: "position", Kind: Number},
		{Name: "hidden", Kind: Bool},
	}},
	// Where a category comes in one shop, if not in the list's usual order.
	{Name: "aisle", Fields: []Field{
		{Name: "shop", Kind: Ref},
		{Name: "category", Kind: Ref},
		{Name: "position", Kind: Number},
	}},
	// What a list remembers about everything of one name.
	{Name: "product", Fields: []Field{
		{Name: "name", Kind: String, Max: 200},
		{Name: "category", Kind: Ref},      // null means guess from the name
		{Name: "categoryAt", Kind: Number}, // when someone chose that, also if they chose to guess
		{Name: "boughtAt", Kind: Number},
		{Name: "sameAs", Kind: String, Max: 200}, // a name that says better what it is, if someone chose one
	}},
	// Says that a product is bought in a shop. Without any, it's bought anywhere.
	// So is an item that says so itself.
	{Name: "productShop", Fields: []Field{
		{Name: "product", Kind: Ref},
		{Name: "shop", Kind: Ref},
	}},

	// A recipe book, holding everything about its recipes.
	{Name: "book", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
	}},
	{Name: "recipe", Fields: []Field{
		{Name: "title", Kind: String, Max: 200, Merge: Words},
		{Name: "servings", Kind: Number, Merge: Keep},
		{Name: "servingsUnit", Kind: String, Max: 100, Merge: Keep}, // what servings counts, such as "buns"; "" means servings
		{Name: "prepMinutes", Kind: Number, Merge: Keep},
		{Name: "cookMinutes", Kind: Number, Merge: Keep},
		{Name: "notes", Kind: String, Max: 10000, Merge: Prose},
		{Name: "nutrition", Kind: String, Max: 2000}, // as stated by the source
		{Name: "sourceName", Kind: String, Max: 200},
		{Name: "sourceUrl", Kind: String, Max: 2000},
		{Name: "photoUrl", Kind: String, Max: 2000}, // where the source has its photo
		{Name: "photo", Kind: String, Max: 64},      // id of our own copy, see docs/architecture.md
		{Name: "importId", Kind: String, Max: 100},  // recognizes a recipe that is imported again
		{Name: "createdAt", Kind: Number},
	}},
	// One line of a recipe's ingredients. The text is what people write and
	// see. The rest is worked out from it by web/src/recipes/ingredient.ts and
	// always written together with it. The server can't do that, so when it
	// changes the text it clears them, and the app reads the text instead.
	{Name: "ingredient", PartOf: "recipe", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "position", Kind: Number},
		{Name: "text", Kind: String, Max: 500, Merge: Words},
		{Name: "heading", Kind: Bool}, // names the group of ingredients that follows
		{Name: "quantity", Kind: Number, From: "text"},
		{Name: "quantityMax", Kind: Number, From: "text"}, // the end of a range such as 2-3
		{Name: "unit", Kind: String, Max: 20, From: "text"},
		{Name: "name", Kind: String, Max: 200, From: "text"},
		{Name: "note", Kind: String, Max: 500, From: "text"},
		{Name: "preparation", Kind: String, Max: 200, Merge: Words}, // what to do with it before cooking, "finely chopped", if the text doesn't say
	}},
	{Name: "step", PartOf: "recipe", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "position", Kind: Number},
		{Name: "text", Kind: String, Max: 5000, Merge: Words},
		{Name: "heading", Kind: Bool},
	}},
	// Another recipe that a recipe uses as one of its parts, such as the pastry
	// of a pie. web/src/recipes/subrecipes.ts puts the two together. It may be
	// in a book that not everyone sees, so the title is copied.
	{Name: "subrecipe", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "uses", Kind: Ref},
		{Name: "title", Kind: String, Max: 200},
		{Name: "batches", Kind: Number}, // how often to make it for the recipe as written, null means once
		{Name: "position", Kind: Number},
	}},
	{Name: "recipeTag", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "name", Kind: String, Max: 50},
	}},
	// One person's opinion of a recipe. Its id is made of the recipe's and the
	// user's, so that nobody has two.
	{Name: "rating", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "user", Kind: String, Max: 64},
		{Name: "stars", Kind: Number}, // 1 to 5, null when taken back
	}},
	// What an ingredient usually costs, for estimating what recipes cost. Its
	// id is made of the name, so that a book has one price for each.
	{Name: "price", Fields: []Field{
		{Name: "name", Kind: String, Max: 200},
		{Name: "kronor", Kind: Number},
		{Name: "quantity", Kind: Number}, // how much one gets for it, such as 500 g
		{Name: "unit", Kind: String, Max: 20},
	}},

	// A meal plan: a calendar and a queue. web/src/plan.ts reads and writes
	// what's in it. Recipes are in other scopes, which not everyone who sees
	// the plan may see, so their titles are kept here too.
	{Name: "plan", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
	}},
	// Something to eat on a day. Those of past days are the record of what
	// was cooked.
	{Name: "meal", Fields: []Field{
		{Name: "date", Kind: String, Max: 10}, // "2026-12-24", the same day in every time zone
		{Name: "slot", Kind: String, Max: 20}, // "breakfast", "lunch", "dinner", "snack" or ""
		{Name: "recipe", Kind: Ref},           // null for the likes of "Leftovers"
		{Name: "title", Kind: String, Max: 200, Merge: Words},
		{Name: "servings", Kind: Number, Merge: Keep}, // null means as many as the recipe makes
		{Name: "note", Kind: String, Merge: Prose},
		{Name: "createdAt", Kind: Number},
		{Name: "shoppedAt", Kind: Number}, // when its ingredients went on a shopping list
	}},
	// A recipe to cook some time. Its id is made of the recipe's, so that a
	// recipe is in the queue once, whoever put it there.
	{Name: "queued", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "title", Kind: String, Max: 200},
		{Name: "addedAt", Kind: Number},
	}},
	// What a person answered when the plan suggested a recipe. Its id is made
	// of the user's and the recipe's. web/src/suggest.ts explains the use.
	{Name: "swipe", Fields: []Field{
		{Name: "recipe", Kind: Ref},
		{Name: "user", Kind: String, Max: 64},
		{Name: "yes", Kind: Number},    // how many times, ever
		{Name: "no", Kind: Number},     // how many times, ever
		{Name: "passes", Kind: Number}, // how many times no since the last yes
		{Name: "at", Kind: Number},     // when they answered last
	}},
	// A book or a tag whose recipes the plan never suggests. Its id is made of
	// which one it is.
	{Name: "leftOut", Fields: []Field{
		{Name: "book", Kind: Ref},
		{Name: "tag", Kind: String, Max: 50}, // in lower case, or "" for a book
	}},

	// Holds the rules below that apply to one person only. Nobody shares it.
	{Name: "tastes", Root: true, Fields: []Field{
		{Name: "name", Kind: String, Max: 100},
	}},
	// An ingredient that's always skipped or replaced, for everyone in the
	// household it's in, or for one person. Its id is made of the ingredient's
	// name. web/src/recipes/rules.ts explains the use.
	{Name: "ingredientRule", Fields: []Field{
		{Name: "ingredient", Kind: String, Max: 200},  // "cilantro", or "1 chili" to convert amounts
		{Name: "replacement", Kind: String, Max: 200}, // "1 tsp sambal oelek", or "" to skip it
	}},
	// Something people have at home, so that they needn't buy it for a recipe.
	// There's no amount. It's in the same places as the rules above, and its id
	// is made of the name. web/src/recipes/home.ts explains the use.
	{Name: "atHome", Fields: []Field{
		{Name: "name", Kind: String, Max: 200},
		{Name: "always", Kind: Bool}, // a staple, such as flour, and not just what's there now
		{Name: "addedAt", Kind: Number},
	}},
	// An ingredient that people don't want suggested as something at home. It's
	// in the same places, and its id is made of the name and of always.
	{Name: "homeSkip", Fields: []Field{
		{Name: "name", Kind: String, Max: 200},
		{Name: "always", Kind: Bool}, // not as a staple, rather than not as what's there now
		{Name: "at", Kind: Number},
	}},
	// The category that everything of a name has on every list. It's in the same
	// places, and its id is made of the name. Lists have categories of their
	// own, so this says which one it is by what they have in common.
	// web/src/lists.ts explains the use.
	{Name: "ingredientCategory", Fields: []Field{
		{Name: "name", Kind: String, Max: 200},
		{Name: "category", Kind: String, Max: 20},      // key of a built-in one, or "other"
		{Name: "categoryName", Kind: String, Max: 100}, // or the name of one that people added. Without either, guess
		{Name: "at", Kind: Number},                     // when someone chose that
	}},

	// What someone wrote and someone else overwrote without having seen it, for
	// people to choose from. The server makes these, in the same scope.
	{Name: "overwritten", Fields: []Field{
		{Name: "about", Kind: Ref},                // what it shows with: a recipe, item or meal
		{Name: "entity", Kind: Ref},               // whose field it was, such as an ingredient
		{Name: "kind", Kind: String, Max: 50},     // the type of that
		{Name: "field", Kind: String, Max: 50},    // its name
		{Name: "value", Kind: String, Max: 10000}, // numbers too, as text
		{Name: "at", Kind: Number},
	}},
}
