package platformtest

import (
	"path/filepath"
	"testing"

	"github.com/simonschneider/apps/internal/platform/store"
)

// CheckTables is for an app's test of its migrations. It checks that they end
// up with the tables that the shared code is tested with.
func CheckTables(t *testing.T, s *store.Store, combines bool) {
	t.Helper()
	shared, err := Open(filepath.Join(t.TempDir(), "shared.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer shared.Close()
	want, got := tables(t, shared), tables(t, s)
	for table, columns := range want {
		if got[table] == nil {
			if table != "merged_edits" || combines {
				t.Errorf("there's no table %s", table)
			}
			continue
		}
		for name, typ := range columns {
			if table == "grants" && name == "household_id" && !s.HasHouseholds() {
				continue
			}
			if got[table][name] != typ {
				t.Errorf("%s.%s is %q, want %q", table, name, got[table][name], typ)
			}
		}
	}
}

// tables returns the types of all columns of tables and views.
func tables(t *testing.T, s *store.Store) map[string]map[string]string {
	t.Helper()
	rows, err := s.DB.Query(`SELECT m.name, c.name, CASE m.type WHEN 'table' THEN c.type ELSE 'any' END FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type IN ('table', 'view')`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[string]map[string]string{}
	for rows.Next() {
		var table, column, typ string
		if err := rows.Scan(&table, &column, &typ); err != nil {
			t.Fatal(err)
		}
		if out[table] == nil {
			out[table] = map[string]string{}
		}
		out[table][column] = typ
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}
