package store

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"testing/fstest"
	"time"

	"github.com/simonschneider/apps/internal/platform/database"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func plain(t *testing.T, v any) (out any) {
	t.Helper()
	b, err := json.Marshal(v)
	if err == nil {
		err = json.Unmarshal(b, &out)
	}
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestRecords(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/records.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name                 string
		Record, Fields, Back json.RawMessage
		ID                   string
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			e, ok := fromRecord("log_sam", c.Record, time.Now())
			if ok != (c.ID != "") {
				t.Fatalf("got %v", ok)
			}
			if !ok {
				return
			}
			if e.ID != c.ID || !platform.ValidID(e.ID) {
				t.Errorf("got id %s, want %s", e.ID, c.ID)
			}
			if got, want := plain(t, e.Fields), plain(t, c.Fields); !reflect.DeepEqual(got, want) {
				t.Errorf("got %v, want %v", got, want)
			}
			back := c.Back
			if back == nil {
				back = c.Record
			}
			if got, want := plain(t, toRecord(e)), plain(t, back); !reflect.DeepEqual(got, want) {
				t.Errorf("got back %v, want %v", got, want)
			}
		})
	}
}

func TestRecordsFromTheFutureDontWinForever(t *testing.T) {
	now := time.Now()
	e, _ := fromRecord("log_sam", []byte(`{"id":"ex-squat","type":"exercise","updatedAt":99999999999999}`), now)
	if got := platform.StampTime(e.Stamps["key"]); got.After(now) {
		t.Errorf("got %v", got)
	}
}

// before opens a database that the last version with tables of its own made,
// after changing it with the statements.
func before(t *testing.T, statements ...string) *Store {
	t.Helper()
	script, err := os.ReadFile("../../testdata/before.sql")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "workout.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range append([]string{string(script)}, statements...) {
		if _, err := db.Exec(s); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	st, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	// Opening it once more changes nothing.
	again, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	again.Close()
	return st
}

// What's in testdata/before.sql.
const (
	samsSession   = "MaSC2iOxg83bg1s5L66qKqh5Wc5A63WuLksZbAggtmo"
	alicesSession = "k-jWl4MJDZhJzmL9dhdoGtereTsrbqrx8QfccyryBfg"
	samsBackup    = "75QGmJ6FaZT1vbl2IJpRlRmvdgT_b5XoTdcmLZVtRTk"
)

func TestEverythingMovesToTheNewTables(t *testing.T) {
	st := before(t)
	ctx := t.Context()

	sam, expires, err := st.Session(ctx, samsSession)
	if err != nil || sam.Name != "Sam" || sam.ID != accountName("passkey", "O0gR-i4UBdQI-Jkrrr9VWg") || expires.Unix() != 4102444800 {
		t.Fatalf("got %+v %v %v", sam, expires, err)
	}
	alice, _, err := st.Session(ctx, alicesSession)
	if err != nil || alice.Name != "Alice" {
		t.Fatalf("got %+v %v", alice, err)
	}
	if again, err := st.UpsertUser(ctx, "https://id.example.com", "alice-1", "Alice", ""); err != nil || again.ID != alice.ID {
		t.Errorf("signing in through the provider makes another account: %+v %v", again, err)
	}
	if err := st.UseIssuer(ctx, "https://id.example.com/"); err != nil {
		t.Fatal(err)
	}
	if again, err := st.UpsertUser(ctx, "https://id.example.com/", "alice-1", "Alice", ""); err != nil || again.ID != alice.ID {
		t.Errorf("a slash makes another account: %+v %v", again, err)
	}
	keys, err := st.Passkeys(ctx, sam.ID)
	if err != nil || len(keys) != 1 || keys[0].CreatedAt != 1767085200000 {
		t.Errorf("got %+v %v", keys, err)
	}
	tokens, err := st.BackupTokens(ctx, sam.ID)
	if err != nil || len(tokens) != 1 || tokens[0].UsedAt != nil || tokens[0].CreatedAt != 1767085200000 {
		t.Errorf("got %+v %v", tokens, err)
	}

	file, err := st.Export(ctx, samsBackup)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]any{}
	for _, r := range file.Records {
		got[r["id"].(string)] = plain(t, r)
	}
	// All but the one of an unknown type, which stays in the old table.
	want := map[string]any{}
	rows, err := st.DB.Query(`SELECT id, data FROM old_records WHERE user_id = 1 AND id <> 'something'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, data string
		if err := rows.Scan(&id, &data); err != nil {
			t.Fatal(err)
		}
		r := plain(t, json.RawMessage(data)).(map[string]any)
		r["updatedAt"] = float64(int64(r["updatedAt"].(float64)))
		want[id] = r
	}
	if len(want) != 7 || !reflect.DeepEqual(got, want) {
		t.Errorf("got %v\nwant %v", got, want)
	}

	// They sync like anything else, deleted ones left out on a new device.
	for user, count := range map[string]int{sam.ID: 7, alice.ID: 2} {
		res, _, err := st.Sync(ctx, user, platform.SyncRequest{})
		if err != nil || len(res.Scopes) != 1 || res.Scopes[0].ID != LogID(user) || res.Scopes[0].Role != platform.Owner || len(res.Changes) != count {
			t.Errorf("%s: got %+v %v", user, res, err)
		}
	}
}

func TestDatabasesFromBeforePasskeys(t *testing.T) {
	st := before(t, `DROP TABLE passkeys; DROP TABLE backup_tokens; DROP TABLE challenges; DROP TABLE links; ALTER TABLE sessions DROP COLUMN passkey_id`)
	if _, _, err := st.Session(t.Context(), alicesSession); err != nil {
		t.Error(err)
	}
}

func TestOldTablesAreDropped(t *testing.T) {
	left := func(st *Store) string {
		var names string
		if err := st.DB.QueryRow(`SELECT coalesce(group_concat(name, ' ' ORDER BY name), '') FROM sqlite_master WHERE type = 'table' AND name LIKE 'old~_%' ESCAPE '~'`).Scan(&names); err != nil {
			t.Fatal(err)
		}
		return names
	}
	if got := left(before(t, `DELETE FROM records WHERE id = 'something'`)); got != "" {
		t.Errorf("left: %s", got)
	}
	// One of an unknown type is nowhere else.
	if got := left(before(t)); got != "old_records old_users" {
		t.Errorf("left: %s", got)
	}
	if got := left(before(t, `DROP TABLE passkeys; DROP TABLE backup_tokens; DROP TABLE challenges; DROP TABLE links; DELETE FROM records WHERE id = 'something'; ALTER TABLE sessions DROP COLUMN passkey_id`)); got != "" {
		t.Errorf("left: %s", got)
	}
}

// Databases that were moved before there was 003 have the old tables still.
func TestOldTablesAreDroppedLater(t *testing.T) {
	path := filepath.Join(t.TempDir(), "workout.db")
	raw, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	script, _ := os.ReadFile("../../testdata/before.sql")
	if _, err := raw.Exec(string(script) + `; DELETE FROM records WHERE id = 'something'`); err != nil {
		t.Fatal(err)
	}
	raw.Close()
	db, err := database.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	first := fstest.MapFS{}
	for _, name := range []string{"migrations/001_before.sql", "migrations/002_initial.sql"} {
		data, err := migrations.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		first[name] = &fstest.MapFile{Data: data}
	}
	s, err := platform.New(db, types, first, map[string]platform.Migration{"migrations/001_before.sql": putAside, "migrations/002_initial.sql": copyFromBefore})
	if err != nil {
		t.Fatal(err)
	}
	records := func(st *Store) int {
		file, err := st.Export(t.Context(), samsBackup)
		if err != nil {
			t.Fatal(err)
		}
		return len(file.Records)
	}
	if n := records(&Store{s}); n != 7 {
		t.Fatalf("got %d", n)
	}
	s.Close()

	st, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	var old int
	if err := st.DB.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name LIKE 'old~_%' ESCAPE '~'`).Scan(&old); err != nil || old != 0 {
		t.Errorf("%d are left, %v", old, err)
	}
	if n := records(st); n != 7 {
		t.Errorf("got %d", n)
	}
	if _, _, err := st.Session(t.Context(), samsSession); err != nil {
		t.Error(err)
	}
}

func TestNothingChangesIfMovingFails(t *testing.T) {
	path := filepath.Join(t.TempDir(), "workout.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	script, _ := os.ReadFile("../../testdata/before.sql")
	// Someone's passkey without a user, which the new table doesn't allow.
	if _, err := db.Exec(string(script) + `; INSERT INTO passkeys VALUES ('x', 99, x'01', 'Phone', 1, 1)`); err != nil {
		t.Fatal(err)
	}
	if st, err := Open(path); err == nil {
		st.Close()
		t.Fatal("no error")
	}
	var records int
	if err := db.QueryRow(`SELECT count(*) FROM records`).Scan(&records); err != nil || records != 9 {
		t.Errorf("got %d %v", records, err)
	}
}
