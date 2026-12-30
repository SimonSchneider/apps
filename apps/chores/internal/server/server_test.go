package server

import (
	"context"
	"io/fs"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/simonschneider/apps/apps/chores/internal/auth"
	"github.com/simonschneider/apps/apps/chores/internal/store"
	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func start(t *testing.T) (*platformtest.Env, *store.Store) {
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return platformtest.Start(t, func(done context.Context, cfg signin.Config, webApp fs.FS) (http.Handler, error) {
		return New(done, st, auth.New(cfg, st), cfg.PublicURL, webApp)
	}), st
}

// What every app does is tested in internal/platform/server. This is about
// whether it's put together right.
func TestServer(t *testing.T) {
	e, _ := start(t)
	anna := e.Login("Anna")
	res := anna.Sync(platformtest.Write("list", "list-aaa", "list-aaa", "Home"))
	if len(res.Results) != 1 || res.Results[0] != platform.Accepted {
		t.Errorf("got %+v", res.Results)
	}
	var export platform.Export
	if status, body := e.Backup("/api/backup", anna.BackupToken(), &export); status != 200 || len(export.Entities) != 1 {
		t.Errorf("got %d %s", status, body)
	}
}

func write(typ, id string, fields map[string]any) map[string]any {
	op := platformtest.Write(typ, "list-aaa", id, "")
	op["fields"] = fields
	return op
}

func TestCalendar(t *testing.T) {
	e, st := start(t)
	anna := e.Login("Anna")
	// Not the clock that sessions go by, as that would end them.
	now := time.Now().UTC()
	day := func(days int) string { return now.AddDate(0, 0, days).Format(time.DateOnly) }
	res := anna.Sync(
		write("list", "list-aaa", map[string]any{"name": "Home"}),
		write("chore", "overdue-1", map[string]any{"name": "Bins; paper, glass", "link": "https://example.com", "createdOn": day(-9)}),
		write("chore", "weekly-11", map[string]any{"name": "Vacuum", "repeat": "days", "interval": 7, "createdOn": day(-30)}),
		write("chore", "finished1", map[string]any{"name": "Shelf", "createdOn": day(-30)}),
		write("chore", "deleted-1", map[string]any{"name": "Gone", "createdOn": day(-30), "deleted": true}),
		write("done", "weekly-11-a", map[string]any{"chore": "weekly-11", "day": day(-3)}),
		write("done", "weekly-11-b", map[string]any{"chore": "weekly-11", "day": day(-10)}),
		write("done", "weekly-11-c", map[string]any{"chore": "weekly-11", "day": day(-1), "deleted": true}),
		write("done", "finished1-a", map[string]any{"chore": "finished1", "day": day(-3)}),
	)
	for i, r := range res.Results {
		if r != platform.Accepted {
			t.Fatalf("edit %d: %q", i, r)
		}
	}
	var made struct{ Token string }
	anna.Call("POST", "/api/lists/list-aaa/calendars", nil, 201, &made)
	address := "/api/calendar/" + made.Token + "/chores.ics"
	status, body := e.Backup(address, "", nil)
	got := string(body)
	if status != 200 {
		t.Fatalf("got %d %s", status, got)
	}
	compact := func(days int) string { return now.AddDate(0, 0, days).Format("20060102") }
	for _, want := range []string{
		"X-WR-CALNAME:Home\r\n",
		"DTSTART;VALUE=DATE:" + compact(0) + "\r\nDTEND;VALUE=DATE:" + compact(1) + "\r\nSUMMARY:Bins\\; paper\\, glass\r\nDESCRIPTION:https://example.com\r\n",
		"DTSTART;VALUE=DATE:" + compact(4) + "\r\nDTEND;VALUE=DATE:" + compact(5) + "\r\nSUMMARY:Vacuum\r\n",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("%q isn't in\n%s", want, got)
		}
	}
	if n := strings.Count(got, "BEGIN:VEVENT"); n != 2 {
		t.Errorf("got %d events, want 2", n)
	}

	bert := e.Login("Bert")
	bert.Call("POST", "/api/lists/list-aaa/calendars", nil, 404, nil)
	var links []store.CalendarLink
	anna.Call("GET", "/api/lists/list-aaa/calendars", nil, 200, &links)
	if len(links) != 1 || links[0].UsedAt == nil {
		t.Fatalf("got %+v", links)
	}
	bert.Call("DELETE", "/api/lists/list-aaa/calendars/"+links[0].ID, nil, 204, nil)
	if status, _ := e.Backup(address, "", nil); status != 200 {
		t.Error("someone else turned the link off")
	}
	// Losing access ends it, as does turning it off.
	if _, err := st.DB.Exec(`UPDATE grants SET user_id = ?`, bert.User.ID); err != nil {
		t.Fatal(err)
	}
	if status, _ := e.Backup(address, "", nil); status != 404 {
		t.Errorf("got %d without access", status)
	}
	if _, err := st.DB.Exec(`UPDATE grants SET user_id = ?`, anna.User.ID); err != nil {
		t.Fatal(err)
	}
	anna.Call("DELETE", "/api/lists/list-aaa/calendars/"+links[0].ID, nil, 204, nil)
	if status, _ := e.Backup(address, "", nil); status != 404 {
		t.Errorf("got %d after turning it off", status)
	}
}

func TestLongLines(t *testing.T) {
	for part := range strings.SplitSeq(fold("SUMMARY:"+strings.Repeat("städa ", 40)), "\r\n") {
		if len(part) > 75 || !utf8.ValidString(part) {
			t.Errorf("%d bytes: %q", len(part), part)
		}
	}
}
