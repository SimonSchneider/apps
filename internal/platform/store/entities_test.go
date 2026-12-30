package store_test

import (
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"testing"

	"github.com/simonschneider/apps/internal/platform/platformtest"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

func TestMerge(t *testing.T) {
	raw, err := os.ReadFile("../testdata/merge.json")
	if err != nil {
		t.Fatal(err)
	}
	type write struct {
		Stamp  string
		Fields map[string]json.RawMessage
	}
	var cases []struct {
		Name   string
		Fields map[string]json.RawMessage
		Stamps map[string]string
		Writes []write
		Want   map[string]json.RawMessage
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			forward := slices.Clone(c.Writes)
			backward := slices.Clone(c.Writes)
			slices.Reverse(backward)
			// Arrival order must not matter, nor must a retry.
			for _, order := range [][]write{forward, backward, append(slices.Clone(backward), forward...)} {
				fields, stamps := map[string]json.RawMessage{}, map[string]string{}
				item, _ := platformtest.Types.Lookup("listItem")
				for k, v := range c.Fields {
					fields[k], stamps[k] = v, c.Stamps[k]
				}
				for _, w := range order {
					platform.Merge(item, &platform.Entity{Fields: fields, Stamps: stamps}, platform.Op{Fields: w.Fields, Stamp: w.Stamp})
				}
				if !reflect.DeepEqual(fields, c.Want) {
					t.Fatalf("got %s, want %s", platformtest.JSON(fields), platformtest.JSON(c.Want))
				}
			}
		})
	}
}

func TestConflicts(t *testing.T) {
	raw, err := os.ReadFile("../testdata/conflicts.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name   string
		Type   string
		Fields map[string]json.RawMessage
		Edits  []platform.Op
		Want   map[string]any
		Lost   map[string]any // by field
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			typ, ok := platformtest.Types.Lookup(c.Type)
			if !ok {
				t.Fatal("no such type")
			}
			e := platform.Entity{Fields: c.Fields, Stamps: map[string]string{}}
			for name := range c.Fields {
				e.Stamps[name] = "0190000000000000-original"
			}
			lost := map[string]any{}
			for _, op := range c.Edits {
				_, gone := platform.Merge(typ, &e, op)
				for _, l := range gone {
					lost[l.Field] = l.Value
				}
			}
			var got map[string]any
			if err := json.Unmarshal([]byte(platformtest.JSON(e.Fields)), &got); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, c.Want) {
				t.Errorf("got %s, want %s", platformtest.JSON(got), platformtest.JSON(c.Want))
			}
			if len(lost)+len(c.Lost) > 0 && !reflect.DeepEqual(lost, c.Lost) {
				t.Errorf("lost %s, want %s", platformtest.JSON(lost), platformtest.JSON(c.Lost))
			}
		})
	}
}
