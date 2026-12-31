package model

// This file is part of the pefi reference recorder, not of pefigo.

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"

	"github.com/SimonSchneider/goslu/date"
)

// RefCasesEnv names the directory of recorded cases (its .jsonl files) the plain entry point is
// checked against. Tax tables a case names by a file are read from the directory above it.
const RefCasesEnv = "PEFI_REFERENCE_CASES"

// TestPlainEntryPointReproducesEveryRecordedCase works out the expect of every recorded case again
// from its export, given and today alone, with no database, and requires it to be the recorded one,
// byte for byte.
func TestPlainEntryPointReproducesEveryRecordedCase(t *testing.T) {
	dir := os.Getenv(RefCasesEnv)
	if dir == "" {
		t.Skip(RefCasesEnv + " is not set")
	}
	files, err := filepath.Glob(filepath.Join(dir, "*.jsonl"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no case files in %s (%v)", dir, err)
	}
	readRef := func(name string) ([][4]float64, error) {
		raw, err := os.ReadFile(filepath.Join(dir, "..", name))
		if err != nil {
			return nil, err
		}
		var table struct {
			Rows [][4]float64 `json:"rows"`
		}
		return table.Rows, json.Unmarshal(raw, &table)
	}
	cases, failed := 0, 0
	for _, file := range files {
		f, err := os.Open(file)
		if err != nil {
			t.Fatal(err)
		}
		scanner := bufio.NewScanner(f)
		scanner.Buffer(nil, 64<<20)
		for scanner.Scan() {
			var c struct {
				Name      string          `json:"name"`
				Today     date.Date       `json:"today"`
				Uncertain bool            `json:"uncertain"`
				Export    Export          `json:"export"`
				Given     RefGiven        `json:"given"`
				Expect    json.RawMessage `json:"expect"`
			}
			if err := json.Unmarshal(scanner.Bytes(), &c); err != nil {
				t.Fatalf("%s: %v", file, err)
			}
			cases++
			expect, err := PlainExpect(t.Context(), c.Export, c.Given, c.Today, c.Uncertain, readRef)
			if err != nil {
				failed++
				t.Errorf("%s: %v", c.Name, err)
				continue
			}
			got, err := json.Marshal(expect)
			if err != nil {
				t.Fatalf("%s: %v", c.Name, err)
			}
			if !bytes.Equal(got, c.Expect) {
				failed++
				if failed <= 40 {
					t.Errorf("%s (%s): %s", c.Name, filepath.Base(file), firstDifference(got, c.Expect))
				}
			}
		}
		if err := scanner.Err(); err != nil {
			t.Fatal(err)
		}
		f.Close()
	}
	t.Logf("the plain entry point reproduced %d of %d cases", cases-failed, cases)
}

// firstDifference says where two JSON documents first differ.
func firstDifference(got, want []byte) string {
	var g, w any
	if err := json.Unmarshal(got, &g); err != nil {
		return err.Error()
	}
	if err := json.Unmarshal(want, &w); err != nil {
		return err.Error()
	}
	if path, a, b, differs := differ("expect", g, w); differs {
		return fmt.Sprintf("%s: plain %s, recorded %s", path, short(a), short(b))
	}
	return "the same values, written differently"
}

func short(v any) string {
	b, _ := json.Marshal(v)
	if len(b) > 300 {
		b = append(b[:300], "..."...)
	}
	return string(b)
}

func differ(path string, a, b any) (string, any, any, bool) {
	switch av := a.(type) {
	case map[string]any:
		bv, ok := b.(map[string]any)
		if !ok {
			return path, a, b, true
		}
		keys := make(map[string]bool)
		for k := range av {
			keys[k] = true
		}
		for k := range bv {
			keys[k] = true
		}
		sorted := make([]string, 0, len(keys))
		for k := range keys {
			sorted = append(sorted, k)
		}
		sort.Strings(sorted)
		for _, k := range sorted {
			x, inA := av[k]
			y, inB := bv[k]
			if !inA || !inB {
				return path + "." + k, x, y, true
			}
			if p, x, y, d := differ(path+"."+k, x, y); d {
				return p, x, y, true
			}
		}
		return "", nil, nil, false
	case []any:
		bv, ok := b.([]any)
		if !ok {
			return path, a, b, true
		}
		for i := range min(len(av), len(bv)) {
			if p, x, y, d := differ(fmt.Sprintf("%s[%d]", path, i), av[i], bv[i]); d {
				return p, x, y, true
			}
		}
		if len(av) != len(bv) {
			return path, fmt.Sprintf("%d entries", len(av)), fmt.Sprintf("%d entries", len(bv)), true
		}
		return "", nil, nil, false
	}
	return path, a, b, !reflect.DeepEqual(a, b)
}
