package store

import (
	"encoding/json"
	"errors"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

const (
	bookID  = "book-book-1"
	stewID  = "stew-stew-1"
	onionID = "onion-onion"
	saltID  = "salt-salt-1"
	stepID  = "step-step-1"
	tagID   = "tag-tag-tag"
)

// cook returns someone with a book that has a recipe.
func (f *fixture) cook() *platformtest.Device {
	f.Helper()
	d := f.User("anna")
	d.Push(
		f.Op("book", bookID, bookID, `{"name":"Weekdays"}`),
		f.Op("recipe", bookID, stewID, `{"title":"stew","servings":4}`),
		f.Op("ingredient", bookID, onionID, `{"recipe":"`+stewID+`","position":0,"text":"1 onion","quantity":1,"name":"onion"}`),
		f.Op("ingredient", bookID, saltID, `{"recipe":"`+stewID+`","position":1,"text":"salt","name":"salt"}`),
		f.Op("step", bookID, stepID, `{"recipe":"`+stewID+`","position":0,"text":"Fry."}`),
		f.Op("recipeTag", bookID, tagID, `{"recipe":"`+stewID+`","name":"Weekday"}`),
	)
	return d
}

func (f *fixture) recipe(d *platformtest.Device) Recipe {
	f.Helper()
	found, err := f.Recipes(f.Context(), d.User, []string{stewID})
	f.Must(err)
	if len(found) != 1 {
		f.Fatalf("found %d recipes", len(found))
	}
	return found[0]
}

func ptr[T any](v T) *T { return &v }

func texts(lines []Line) (out []string) {
	for _, l := range lines {
		out = append(out, l.Text)
	}
	return out
}

func TestUpdateRecipe(t *testing.T) {
	f := newFixture(t)
	anna, bert := f.cook(), f.User("bert")
	f.Join(anna, bert, bookID, platform.Viewer)
	before := f.recipe(anna)
	change := RecipeChange{
		ID: stewID, Version: before.Version, Title: ptr("Onion stew"), Servings: ptr(0.0), Tags: ptr([]string{"weekday", "Swedish", "swedish"}),
		Ingredients: ptr([]LineChange{
			{Text: "Base", Heading: true},
			{ID: saltID, Text: "salt"},
			{Text: "2 dl  cream\n"},
			{ID: onionID, Text: "1 yellow onion", Preparation: ptr("chopped")},
		}),
	}
	after, affected, err := f.UpdateRecipe(f.Context(), anna.User, change)
	f.Must(err)
	if !slices.Contains(affected, bert.User) {
		t.Error("Bert's devices weren't told")
	}
	if got := texts(after.Ingredients); !slices.Equal(got, []string{"Base", "salt", "2 dl cream", "1 yellow onion"}) {
		t.Errorf("ingredients are %q", got)
	}
	if after.Title != "Onion stew" || after.Servings != 0 || !slices.Equal(after.Tags, []string{"Swedish", "weekday"}) || len(after.Steps) != 1 || after.Version == before.Version {
		t.Errorf("got %+v", after)
	}
	anna.Sync()
	anna.WantField(onionID, "preparation", `"chopped"`)
	anna.WantField(onionID, "name", `""`) // for the app to read again
	anna.WantField(onionID, "quantity", `null`)
	anna.WantField(saltID, "name", `"salt"`)

	_, _, err = f.UpdateRecipe(f.Context(), anna.User, change)
	f.WantErr(err, ErrChanged)

	// What's left out goes, and what isn't mentioned stays.
	after, _, err = f.UpdateRecipe(f.Context(), anna.User, RecipeChange{ID: stewID, Version: after.Version, Ingredients: ptr([]LineChange{{ID: onionID, Text: "1 yellow onion"}})})
	f.Must(err)
	if len(after.Ingredients) != 1 || after.Ingredients[0].Preparation != "chopped" || len(after.Tags) != 2 {
		t.Errorf("got %+v", after)
	}

	_, _, err = f.UpdateRecipe(f.Context(), bert.User, RecipeChange{ID: stewID, Version: after.Version, Title: ptr("Mine")})
	f.WantErr(err, platform.ErrForbidden)
	_, _, err = f.UpdateRecipe(f.Context(), f.User("eve").User, RecipeChange{ID: stewID, Version: after.Version, Title: ptr("Mine")})
	f.WantErr(err, platform.ErrNotFound)
}

func TestSubrecipes(t *testing.T) {
	f := newFixture(t)
	anna, eve := f.cook(), f.User("eve")
	const pastry, butter, secret = "pastry-past-1", "butter-butt-1", "secret-secr-1"
	anna.Push(f.Op("recipe", bookID, pastry, `{"title":"Pastry"}`), f.Op("recipe", bookID, butter, `{"title":"Butter"}`))
	eve.Push(f.Op("book", "eves-book-1", "eves-book-1", `{"name":"E"}`), f.Op("recipe", "eves-book-1", secret, `{"title":"Secret"}`),
		// Anyone can write this, but it isn't part of Anna's recipe.
		f.Op("subrecipe", "eves-book-1", "eves-link-1", `{"recipe":"`+stewID+`","uses":"`+secret+`"}`))
	link := func(recipe string, all ...SubrecipeChange) (Recipe, error) {
		f.Helper()
		found, err := f.Recipes(f.Context(), anna.User, []string{recipe})
		f.Must(err)
		after, _, err := f.UpdateRecipe(f.Context(), anna.User, RecipeChange{ID: recipe, Version: found[0].Version, Subrecipes: &all})
		return after, err
	}
	want := func(r Recipe, titles ...string) {
		f.Helper()
		var got []string
		for _, s := range r.Subrecipes {
			got = append(got, s.Title)
		}
		if !slices.Equal(got, titles) {
			f.Errorf("subrecipes are %q, want %q", got, titles)
		}
	}
	after, err := link(stewID, SubrecipeChange{pastry, ptr(1.5)}, SubrecipeChange{butter, nil})
	f.Must(err)
	want(after, "Pastry", "Butter")
	if len(after.Ingredients) != 2 || after.Subrecipes[0].Batches != 1.5 || after.Subrecipes[1].Batches != 1 {
		t.Errorf("got %+v", after)
	}
	// What isn't said stays, and so does everything if nothing is.
	after, err = link(stewID, SubrecipeChange{butter, nil}, SubrecipeChange{pastry, nil})
	f.Must(err)
	want(after, "Butter", "Pastry")
	if after.Subrecipes[1].Batches != 1.5 {
		t.Errorf("got %+v", after.Subrecipes)
	}
	after, _, err = f.UpdateRecipe(f.Context(), anna.User, RecipeChange{ID: stewID, Version: after.Version, Title: ptr("Pie")})
	f.Must(err)
	want(after, "Butter", "Pastry")

	for name, all := range map[string][]SubrecipeChange{
		"itself":     {{stewID, nil}},
		"twice":      {{pastry, nil}, {pastry, nil}},
		"none of it": {{pastry, ptr(0.0)}},
		"Eve's":      {{secret, nil}},
		"no recipe":  {{onionID, nil}},
	} {
		if _, err := link(stewID, all...); !errors.Is(err, platform.ErrInvalid) {
			t.Errorf("%s: got %v", name, err)
		}
	}
	_, err = link(pastry, SubrecipeChange{butter, nil})
	f.Must(err)
	_, err = link(butter, SubrecipeChange{stewID, nil}) // which is made with pastry, and that with butter
	f.WantErr(err, platform.ErrInvalid)

	after, err = link(stewID)
	f.Must(err)
	want(after)
	_, err = link(butter, SubrecipeChange{stewID, nil})
	f.Must(err)
}

func TestUpdateRecipeIsAllOrNothing(t *testing.T) {
	f := newFixture(t)
	anna := f.cook()
	before := f.recipe(anna)
	for name, lines := range map[string][]LineChange{
		"unknown id": {{ID: stepID, Text: "Fry."}},
		"same twice": {{ID: saltID, Text: "salt"}, {ID: saltID, Text: "salt"}},
		"no text":    {{Text: " "}},
		"none":       {},
	} {
		if _, _, err := f.UpdateRecipe(f.Context(), anna.User, RecipeChange{ID: stewID, Version: before.Version, Title: ptr("New"), Ingredients: &lines}); !errors.Is(err, platform.ErrInvalid) {
			t.Errorf("%s: got %v", name, err)
		}
	}
	if after := f.recipe(anna); after.Version != before.Version || after.Title != "stew" {
		t.Errorf("got %+v", after)
	}
}

func TestServerWinsOverEarlierEditsOfAFastClock(t *testing.T) {
	f := newFixture(t)
	anna := f.cook()
	f.Fixture.Clock += 30_000
	anna.Push(f.Op("ingredient", bookID, onionID, `{"preparation":"sliced"}`))
	_, err := f.SetPreparations(f.Context(), anna.User, stewID, []Preparation{{onionID, "chopped"}})
	f.Must(err)
	if got := f.recipe(anna).Ingredients[0].Preparation; got != "chopped" {
		t.Errorf("got %q", got)
	}
	_, err = f.SetPreparations(f.Context(), anna.User, stewID, []Preparation{{stepID, "chopped"}})
	f.WantErr(err, platform.ErrInvalid)
}

func TestNobodyCanAddToARecipeFromOutside(t *testing.T) {
	f := newFixture(t)
	anna, eve := f.cook(), f.User("eve")
	eve.Push(f.Op("book", "eves-book-1", "eves-book-1", `{"name":"E"}`),
		f.Op("ingredient", "eves-book-1", "eves-line-1", `{"recipe":"`+stewID+`","text":"poison"}`))
	if got := f.recipe(anna); len(got.Ingredients) != 2 {
		t.Errorf("got %+v", got.Ingredients)
	}
	if found, err := f.Recipes(f.Context(), eve.User, []string{stewID}); err != nil || len(found) != 0 {
		t.Errorf("Eve got %v, %v", found, err)
	}
	if all, err := f.RecipeList(f.Context(), eve.User); err != nil || len(all) != 0 {
		t.Errorf("Eve got %v, %v", all, err)
	}
	all, err := f.RecipeList(f.Context(), anna.User)
	f.Must(err)
	if len(all) != 1 || all[0].Book != "Weekdays" || all[0].Ingredients != 2 || all[0].Prepared != 0 || !slices.Equal(all[0].Tags, []string{"Weekday"}) {
		t.Errorf("Anna got %+v", all)
	}
}

func TestChooseCategories(t *testing.T) {
	f := newFixture(t)
	anna := f.cook()
	choose := func(household, category string) error {
		_, err := f.ChooseCategories(f.Context(), anna.User, household, []CategoryChoice{{"Gul  lök", category}})
		return err
	}
	// Without a household, it's for Anna alone.
	f.Must(choose("", "frozen"))
	f.WantErr(choose("", "nonsense"), platform.ErrInvalid)
	home := "home-home-1"
	anna.Push(f.Op("household", home, home, `{"name":"Home"}`), f.Op("list", "list-list-1", "list-list-1", `{"name":"Food"}`),
		f.Op("category", "list-list-1", "own-category", `{"name":"Garden"}`))
	f.Must(choose("", "produce"))
	f.Must(choose("", "Garden"))
	anna.Sync()
	id := home + "-g-tyczwezcd0" // what web/src/lists.ts makes of the name
	anna.WantField(id, "category", `""`)
	anna.WantField(id, "categoryName", `"Garden"`)
	f.WantErr(choose("other-household", "produce"), platform.ErrInvalid)

	anna.Push(f.Op("ingredient", bookID, "onion-two-2", `{"recipe":"`+stewID+`","text":"1 gul lök","name":"gul lök"}`))
	list, err := f.Ingredients(f.Context(), anna.User)
	f.Must(err)
	i := slices.IndexFunc(list.Ingredients, func(i IngredientUse) bool { return i.Name == "gul lök" })
	if i < 0 || list.Ingredients[i].Category != "Garden" || !slices.Contains(list.Categories, "Garden") || len(list.Households) != 1 {
		t.Errorf("got %+v", list)
	}
}

func TestAgentTokens(t *testing.T) {
	f := newFixture(t)
	now := time.Now()
	f.Now = func() time.Time { return now }
	anna := f.User("anna")
	const verifier, challenge = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" // from RFC 7636
	connect := func(client, verifier string) (AgentTokens, error) {
		code, err := f.CreateAgentCode(f.Context(), AgentCode{UserID: anna.User, Client: "client", Name: "Claude", RedirectURI: "https://a.example/", Challenge: challenge})
		f.Must(err)
		tokens, err := f.ConnectAgent(f.Context(), code, client, "https://a.example/", verifier)
		_, again := f.ConnectAgent(f.Context(), code, "client", "https://a.example/", verifier)
		f.WantErr(again, platform.ErrNotFound) // whether or not the first try was right
		return tokens, err
	}
	_, err := connect("other", verifier)
	f.WantErr(err, platform.ErrNotFound)
	_, err = connect("client", "wrong")
	f.WantErr(err, platform.ErrNotFound)
	first, err := connect("client", verifier)
	f.Must(err)
	valid := func(access string) bool {
		user, err := f.AgentUser(f.Context(), access)
		return err == nil && user == anna.User
	}
	if !valid(first.Access) || valid(first.Refresh) {
		t.Fatal("only the access token should let it in")
	}
	now = now.Add(2 * time.Hour)
	if valid(first.Access) {
		t.Fatal("the access token should have expired")
	}
	_, err = f.RefreshAgent(f.Context(), first.Refresh, "other")
	f.WantErr(err, platform.ErrNotFound)
	second, err := f.RefreshAgent(f.Context(), first.Refresh, "client")
	f.Must(err)
	// Two requests at once are no reason to disconnect it.
	_, err = f.RefreshAgent(f.Context(), first.Refresh, "client")
	f.WantErr(err, platform.ErrNotFound)
	if !valid(second.Access) {
		t.Fatal("the new access token should work")
	}
	// Later on, someone else must have the token.
	now = now.Add(5 * time.Minute)
	_, err = f.RefreshAgent(f.Context(), first.Refresh, "client")
	f.WantErr(err, platform.ErrNotFound)
	if agents, _ := f.Agents(f.Context(), anna.User); valid(second.Access) || len(agents) != 0 {
		t.Fatal("it should be disconnected")
	}

	third, err := connect("client", verifier)
	f.Must(err)
	agents, err := f.Agents(f.Context(), anna.User)
	f.Must(err)
	f.Must(f.RemoveAgent(f.Context(), f.User("eve").User, agents[0].ID))
	if !valid(third.Access) {
		t.Fatal("Eve removed Anna's agent")
	}
	f.Must(f.RemoveAgent(f.Context(), anna.User, agents[0].ID))
	if valid(third.Access) {
		t.Fatal("it should be gone")
	}
}

func TestIngredientNameAfterRewrite(t *testing.T) {
	f := newFixture(t)
	d := f.cook()
	before := f.recipe(d)
	_, _, err := f.UpdateRecipe(f.Context(), d.User, RecipeChange{
		ID: stewID, Version: before.Version, Ingredients: ptr([]LineChange{{ID: onionID, Text: "300 g flour"}, {ID: saltID, Text: "salt"}, {Text: "1 cup flour, sifted"}}),
	})
	f.Must(err)
	check := func(want string) {
		t.Helper()
		list, err := f.Ingredients(f.Context(), d.User)
		f.Must(err)
		if len(list.Ingredients) != 2 || !slices.Contains(list.Ingredients, IngredientUse{Name: "flour", Recipes: 1, Category: want}) {
			t.Fatalf("expected one flour entry with category %q, got %+v", want, list.Ingredients)
		}
	}
	check("")
	// A choice from an older version may have the quantity in its name.
	d.Push(f.Op("tastes", "tastes-001", "tastes-001", `{"name":"Only me"}`),
		f.Op("ingredientCategory", "tastes-001", "choice-001", `{"name":"300 g flour","category":"baking","at":1}`))
	check("baking")
	_, err = f.ChooseCategories(f.Context(), d.User, "", []CategoryChoice{{"flour", "other"}})
	f.Must(err)
	check("other")
}

func TestIngredientCategoryNames(t *testing.T) {
	b, err := os.ReadFile("../../testdata/ingredient-names.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases [][2]string
	if err := json.Unmarshal(b, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if got := ingredientName(c[0]); got != c[1] {
			t.Errorf("%q gave %q, want %q", c[0], got, c[1])
		}
	}
}

func TestIngredientUnitsMatchTheApp(t *testing.T) {
	src, err := os.ReadFile("../../web/src/recipes/ingredient.ts")
	if err != nil {
		t.Fatal(err)
	}
	_, units, _ := strings.Cut(string(src), "const units: Record<string, string> = {")
	units, _, _ = strings.Cut(units, "}")
	var names []string
	for _, m := range regexp.MustCompile(`"([^"]+)"`).FindAllStringSubmatch(units, -1) {
		names = append(names, strings.Fields(m[1])...)
	}
	if !slices.Equal(names, strings.Fields(ingredientUnits)) {
		t.Errorf("ingredientUnits should match %q", names)
	}
}

func TestOfflineEditMeetsAgents(t *testing.T) {
	f := newFixture(t)
	anna := f.cook()
	offline := f.From("annaanna", `{"text":"1 onion"}`, f.Op("ingredient", bookID, onionID, `{"text":"2 onion"}`))
	before := f.recipe(anna)
	_, _, err := f.UpdateRecipe(f.Context(), anna.User, RecipeChange{ID: stewID, Version: before.Version, Ingredients: ptr([]LineChange{
		{ID: onionID, Text: "1 onion, chopped"}, {ID: saltID, Text: "salt"},
	})})
	f.Must(err)
	anna.Push(offline)
	if found := anna.Overwritten(); len(found) != 1 || platform.Text(found[0], "value") != "2 onion" {
		t.Errorf("the offline edit is gone: %v", found)
	}
}
