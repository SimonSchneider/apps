package server

import (
	"encoding/json"
	"testing"

	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func TestBackupHasWhatTheUserSees(t *testing.T) {
	e := newEnv(t)
	anna, bert := e.Login("Anna"), e.Login("Bert")
	anna.Sync(platformtest.Write("book", "annas-book", "annas-book", "Weekdays"), platformtest.Write("tastes", "annas-tastes", "annas-tastes", ""))
	recipe := platformtest.Write("recipe", "annas-book", "recipe-stew", "")
	recipe["fields"] = map[string]any{"title": "Stew", "photo": "photo-of-stew", "notes": "", "servings": 4}
	lost := platformtest.Write("recipe", "annas-book", "recipe-soup", "")
	lost["fields"] = map[string]any{"title": "Soup", "photo": "photo-is-lost"}
	gone := platformtest.Write("recipe", "annas-book", "recipe-gone", "")
	gone["fields"] = map[string]any{"title": "Gone", "deleted": true}
	mine, theirs := platformtest.Write("swipe", "annas-book", "swipe-by-anna", ""), platformtest.Write("swipe", "annas-book", "swipe-by-bert", "")
	mine["fields"] = map[string]any{"user": anna.User.ID, "yes": 1}
	theirs["fields"] = map[string]any{"user": bert.User.ID, "yes": 1}
	for i, r := range anna.Sync(recipe, lost, gone, mine, theirs).Results {
		if r != platform.Accepted {
			t.Fatalf("op %d: %s", i, r)
		}
	}
	bert.Sync(platformtest.Write("list", "berts-list", "berts-list", "Bert's"))
	jpeg := []byte("\xff\xd8\xff\xe0 a stew")
	if _, err := e.store.AddPhoto(t.Context(), "photo-of-stew", store.Photo{Type: "image/jpeg", Data: jpeg}); err != nil {
		t.Fatal(err)
	}

	token := anna.BackupToken()
	var got store.Export
	if status, body := e.Backup("/api/backup", token, &got); status != 200 {
		t.Fatalf("got %d %s", status, body)
	}
	found := map[string]platform.SavedEntity{}
	for _, entity := range got.Entities {
		found[entity.ID] = entity
	}
	if len(found) != 4 || found["annas-book"].Type != "book" || found["recipe-soup"].ID == "" || found["swipe-by-anna"].ID == "" || got.User != anna.User.ID {
		t.Fatalf("got %+v", got)
	}
	if stew, _ := json.Marshal(found["recipe-stew"].Fields); string(stew) != `{"photo":"photo-of-stew","servings":4,"title":"Stew"}` {
		t.Errorf("got %s", stew)
	}
	if len(got.Photos) != 1 || got.Photos[0] != (store.SavedPhoto{ID: "photo-of-stew", Type: "image/jpeg", Size: int64(len(jpeg))}) {
		t.Errorf("got %+v", got.Photos)
	}
	if status, body := e.Backup("/api/backup/photos/photo-of-stew", token, nil); status != 200 || string(body) != string(jpeg) {
		t.Errorf("got %d %q", status, body)
	}

	var tokens []platform.BackupToken
	anna.Call("GET", "/api/backup/tokens", nil, 200, &tokens)
	if len(tokens) != 1 || tokens[0].UsedAt == nil {
		t.Fatalf("got %+v", tokens)
	}
	bert.Call("DELETE", "/api/backup/tokens/"+tokens[0].ID, nil, 204, nil)
	if status, _ := e.Backup("/api/backup", token, nil); status != 200 {
		t.Error("someone else removed the token")
	}
	anna.Call("DELETE", "/api/backup/tokens/"+tokens[0].ID, nil, 204, nil)
	for _, path := range []string{"/api/backup", "/api/backup/photos/photo-of-stew"} {
		if status, _ := e.Backup(path, token, nil); status != 401 {
			t.Errorf("%s: a removed token still works: %d", path, status)
		}
	}
}

func TestBackupTokensOnlyDownload(t *testing.T) {
	e := newEnv(t)
	token := e.Login("Anna").BackupToken()
	for _, path := range []string{"/api/agents", "/api/photos/photo-of-stew"} {
		if status, _ := e.Backup(path, token, nil); status != 401 {
			t.Errorf("%s: got %d", path, status)
		}
	}
	if status, _ := e.Backup("/api/backup/photos/photo-of-stew", "Bearer nope", nil); status != 401 {
		t.Errorf("got %d", status)
	}
}
