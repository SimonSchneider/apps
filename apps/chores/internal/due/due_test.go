package due

import (
	"encoding/json"
	"os"
	"testing"
)

func TestNext(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/due.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		About string
		Chore Chore
		Last  *Done
		Count int
		Due   string // null is ""
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if got := Next(c.Chore, c.Last, c.Count); got != c.Due {
			t.Errorf("%s: got %q, want %q", c.About, got, c.Due)
		}
	}
}
