// Command refpack is part of the pefi reference recorder, not of pefigo. It packs what a recording run
// wrote into the files of the reference: the cases, without the empty and the repeated ones, the
// vectors, the shared tax table and a summary of the run.
package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// maxFileBytes is how large a file of cases gets before the next one starts.
const maxFileBytes = 1_900_000

// tables are the tables an export has. A case whose export lacks one is left out: a test dropped it.
var tables = []string{
	"account", "account_snapshot", "account_type", "app_setting", "bill", "bill_account", "bill_amount", "bill_end", "event",
	"full_parental_leave", "growth_model", "investment_round", "partial_parental_leave", "salary", "salary_adjustment", "salary_amount",
	"salary_end", "share_change", "special_date", "startup_share_account", "startup_share_option", "swe_yearly_params", "transfer_template",
	"transfer_template_category", "transfer_template_end",
}

type rawCase struct {
	Name      string          `json:"name"`
	Also      []string        `json:"also,omitempty"`
	Today     string          `json:"today"`
	Uncertain bool            `json:"uncertain,omitempty"`
	Export    json.RawMessage `json:"export"`
	Given     json.RawMessage `json:"given"`
	Expect    json.RawMessage `json:"expect"`
}

type skipped struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

type fileSummary struct {
	Cases         int `json:"cases"`
	Uncertain     int `json:"uncertain"`
	WithForecasts int `json:"with_forecast_points"`
	Bytes         int `json:"bytes"`
}

type summary struct {
	PefigoCommit string `json:"pefigo_commit"`
	Today        string `json:"today"`
	Tests        struct {
		Passed  int      `json:"passed"`
		Failed  []string `json:"failed"`
		Skipped []string `json:"skipped"`
	} `json:"pefigo_tests"`
	FromTests struct {
		Recorded      int       `json:"recorded"`
		Cases         int       `json:"cases"`
		Repeated      int       `json:"repeated"`
		Empty         []string  `json:"empty"`
		MissingTables []string  `json:"missing_tables"`
		NotRecorded   []skipped `json:"not_recorded"`
	} `json:"from_tests"`
	Generated int                       `json:"generated_households"`
	Unsure    int                       `json:"uncertain_households"`
	Cases     map[string]fileSummary    `json:"cases"`
	Vectors   map[string]map[string]int `json:"vectors"`
	Refdata   map[string]int            `json:"refdata_bytes"`
	Bytes     int                       `json:"bytes_of_cases_vectors_and_refdata"`
}

func main() {
	raw := flag.String("raw", "", "the directory the recording run wrote to")
	out := flag.String("out", "", "the directory of the reference")
	testLog := flag.String("testlog", "", "the output of go test -json of the recording run")
	commit := flag.String("commit", "", "the commit of pefigo that was recorded")
	today := flag.String("today", "", "the day pefigo's own tests were recorded on")
	flag.Parse()
	if err := run(*raw, *out, *testLog, *commit, *today); err != nil {
		fmt.Fprintln(os.Stderr, "refpack:", err)
		os.Exit(1)
	}
}

func run(raw, out, testLog, commit, today string) error {
	sum := summary{PefigoCommit: commit, Today: today, Cases: map[string]fileSummary{}, Vectors: map[string]map[string]int{}, Refdata: map[string]int{}}
	sum.Tests.Failed, sum.Tests.Skipped = []string{}, []string{}
	sum.FromTests.Empty, sum.FromTests.MissingTables, sum.FromTests.NotRecorded = []string{}, []string{}, []skipped{}
	if err := readTestLog(testLog, &sum); err != nil {
		return err
	}

	var cases []rawCase
	files, err := filepath.Glob(filepath.Join(raw, "raw-*.jsonl"))
	if err != nil {
		return err
	}
	sort.Strings(files)
	for _, file := range files {
		if err := eachLine(file, func(line []byte) error {
			var c rawCase
			if err := json.Unmarshal(line, &c); err != nil {
				return err
			}
			cases = append(cases, c)
			return nil
		}); err != nil {
			return fmt.Errorf("%s: %w", file, err)
		}
	}
	files, err = filepath.Glob(filepath.Join(raw, "skipped-*.jsonl"))
	if err != nil {
		return err
	}
	sort.Strings(files)
	for _, file := range files {
		if err := eachLine(file, func(line []byte) error {
			var s skipped
			if err := json.Unmarshal(line, &s); err != nil {
				return err
			}
			sum.FromTests.NotRecorded = append(sum.FromTests.NotRecorded, s)
			return nil
		}); err != nil {
			return fmt.Errorf("%s: %w", file, err)
		}
	}
	sort.Slice(sum.FromTests.NotRecorded, func(i, j int) bool { return sum.FromTests.NotRecorded[i].Name < sum.FromTests.NotRecorded[j].Name })
	sort.SliceStable(cases, func(i, j int) bool { return cases[i].Name < cases[j].Name })

	var tests, generated, unsure []rawCase
	seen := map[[32]byte]int{}
	for _, c := range cases {
		switch {
		case strings.HasPrefix(c.Name, "generated/"):
			generated = append(generated, c)
			continue
		case strings.HasPrefix(c.Name, "uncertain/"):
			unsure = append(unsure, c)
			continue
		}
		sum.FromTests.Recorded++
		var export struct {
			Tables map[string]json.RawMessage `json:"tables"`
		}
		if err := json.Unmarshal(c.Export, &export); err != nil {
			return fmt.Errorf("%s: %w", c.Name, err)
		}
		missing, empty := false, true
		for _, table := range tables {
			rows, ok := export.Tables[table]
			if !ok {
				missing = true
			}
			if table != "app_setting" && ok && !bytes.Equal(bytes.TrimSpace(rows), []byte("[]")) && !bytes.Equal(bytes.TrimSpace(rows), []byte("null")) {
				empty = false
			}
		}
		if missing {
			sum.FromTests.MissingTables = append(sum.FromTests.MissingTables, c.Name)
			continue
		}
		if empty {
			sum.FromTests.Empty = append(sum.FromTests.Empty, c.Name)
			continue
		}
		// The same stored data, on the same day, with the same answers given, is the same case.
		tablesJSON, err := json.Marshal(export.Tables)
		if err != nil {
			return err
		}
		key := sha256.Sum256(bytes.Join([][]byte{[]byte(c.Today), tablesJSON, c.Given}, []byte{0}))
		if i, ok := seen[key]; ok {
			tests[i].Also = append(tests[i].Also, c.Name)
			sum.FromTests.Repeated++
			continue
		}
		seen[key] = len(tests)
		tests = append(tests, c)
	}
	sum.FromTests.Cases, sum.Generated, sum.Unsure = len(tests), len(generated), len(unsure)
	sort.SliceStable(generated, func(i, j int) bool { return seedOf(generated[i].Name) < seedOf(generated[j].Name) })
	sort.SliceStable(unsure, func(i, j int) bool { return seedOf(unsure[i].Name) < seedOf(unsure[j].Name) })

	casesDir := filepath.Join(out, "cases")
	if err := os.MkdirAll(casesDir, 0o755); err != nil {
		return err
	}
	for name, list := range map[string][]rawCase{"tests": tests, "generated": generated, "uncertain": unsure} {
		if err := writeCases(casesDir, name, list, &sum); err != nil {
			return err
		}
	}

	// The vectors and the shared tax table are copied as they were written.
	vectors, err := filepath.Glob(filepath.Join(raw, "vectors", "*.json"))
	if err != nil {
		return err
	}
	for _, file := range vectors {
		content, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		var sections map[string]json.RawMessage
		if err := json.Unmarshal(content, &sections); err != nil {
			return fmt.Errorf("%s: %w", file, err)
		}
		counts := map[string]int{}
		for name, section := range sections {
			if name == "about" {
				continue
			}
			var s struct {
				Vectors []json.RawMessage `json:"vectors"`
			}
			if err := json.Unmarshal(section, &s); err != nil {
				return fmt.Errorf("%s: %s: %w", file, name, err)
			}
			counts[name] = len(s.Vectors)
		}
		name := "vectors/" + filepath.Base(file)
		sum.Vectors[name] = counts
		sum.Bytes += len(content)
		if err := writeFile(filepath.Join(out, name), content); err != nil {
			return err
		}
	}
	refdata, err := filepath.Glob(filepath.Join(raw, "tax_table_*.json"))
	if err != nil {
		return err
	}
	for _, file := range refdata {
		content, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		name := "refdata/" + filepath.Base(file)
		sum.Refdata[name] = len(content)
		sum.Bytes += len(content)
		if err := writeFile(filepath.Join(out, name), content); err != nil {
			return err
		}
	}
	for _, f := range sum.Cases {
		sum.Bytes += f.Bytes
	}
	encoded, err := json.MarshalIndent(sum, "", "  ")
	if err != nil {
		return err
	}
	return writeFile(filepath.Join(out, "summary.json"), append(encoded, '\n'))
}

// seedOf is the number a generated household's name ends in.
func seedOf(name string) int {
	var seed int
	fmt.Sscanf(name[strings.LastIndex(name, "/")+1:], "%d", &seed)
	return seed
}

// writeCases writes the cases to name.jsonl, or to name-1.jsonl, name-2.jsonl and so on when they
// don't fit in one file.
func writeCases(dir, name string, cases []rawCase, sum *summary) error {
	var parts [][]byte
	var summaries []fileSummary
	var part bytes.Buffer
	var partSummary fileSummary
	flush := func() {
		if part.Len() > 0 {
			partSummary.Bytes = part.Len()
			parts, summaries = append(parts, bytes.Clone(part.Bytes())), append(summaries, partSummary)
			part.Reset()
			partSummary = fileSummary{}
		}
	}
	for _, c := range cases {
		sort.Strings(c.Also)
		line, err := marshal(c)
		if err != nil {
			return fmt.Errorf("%s: %w", c.Name, err)
		}
		if part.Len() > 0 && part.Len()+len(line)+1 > maxFileBytes {
			flush()
		}
		part.Write(line)
		part.WriteByte('\n')
		partSummary.Cases++
		if c.Uncertain {
			partSummary.Uncertain++
		}
		var expect struct {
			Forecasts map[string]struct {
				Days []string `json:"days"`
			} `json:"forecasts"`
		}
		if err := json.Unmarshal(c.Expect, &expect); err != nil {
			return fmt.Errorf("%s: %w", c.Name, err)
		}
		for _, forecast := range expect.Forecasts {
			if len(forecast.Days) > 0 {
				partSummary.WithForecasts++
				break
			}
		}
	}
	flush()
	for i, content := range parts {
		file := name + ".jsonl"
		if len(parts) > 1 {
			file = fmt.Sprintf("%s-%d.jsonl", name, i+1)
		}
		sum.Cases["cases/"+file] = summaries[i]
		if err := writeFile(filepath.Join(dir, file), content); err != nil {
			return err
		}
	}
	return nil
}

// marshal is json.Marshal without the escaping of <, > and &, so the raw parts of a case stay as they
// were recorded.
func marshal(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(buf.Bytes(), "\n"), nil
}

func writeFile(path string, content []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, content, 0o644)
}

func eachLine(file string, do func(line []byte) error) error {
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	r := bufio.NewReaderSize(f, 1<<20)
	for {
		line, err := r.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			if err := do(line); err != nil {
				return err
			}
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

// readTestLog counts the tests of go test -json: each test and subtest that passed, and the names of
// those that failed or were skipped.
func readTestLog(file string, sum *summary) error {
	if file == "" {
		return nil
	}
	if err := eachLine(file, func(line []byte) error {
		var event struct {
			Action  string `json:"Action"`
			Package string `json:"Package"`
			Test    string `json:"Test"`
		}
		if err := json.Unmarshal(line, &event); err != nil || event.Test == "" {
			return nil // a line that is not an event, such as a build error, is shown by go test itself
		}
		name := strings.TrimPrefix(event.Package, "github.com/SimonSchneider/pefigo/") + ": " + event.Test
		switch event.Action {
		case "pass":
			sum.Tests.Passed++
		case "fail":
			sum.Tests.Failed = append(sum.Tests.Failed, name)
		case "skip":
			sum.Tests.Skipped = append(sum.Tests.Skipped, name)
		}
		return nil
	}); err != nil {
		return err
	}
	sort.Strings(sum.Tests.Failed)
	sort.Strings(sum.Tests.Skipped)
	return nil
}
