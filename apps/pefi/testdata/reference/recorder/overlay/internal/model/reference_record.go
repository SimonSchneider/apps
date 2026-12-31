package model

// This file is part of the pefi reference recorder, not of pefigo. It records a reference case from
// a Service: the stored data as ExportData returns it, what the tax and rate clients answered, and what
// the Service works out for it.

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"github.com/SimonSchneider/goslu/clock"
	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/currency"
	"github.com/SimonSchneider/pefigo/pkg/swe"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

// RefOutEnv is the environment variable that names the directory recorded cases are written to. Without
// it, or without a fixed clock, nothing is recorded.
const RefOutEnv = "PEFI_REFERENCE_OUT"

// RefCase is one reference case: this stored data in, these numbers out.
type RefCase struct {
	Name string `json:"name"`
	// Also are the other tests whose stored data, today and given were the same.
	Also      []string  `json:"also,omitempty"`
	Today     date.Date `json:"today"`
	Uncertain bool      `json:"uncertain,omitempty"`
	Export    Export    `json:"export"`
	Given     RefGiven  `json:"given"`
	Expect    RefExpect `json:"expect"`
}

// RefForecasts are the Forecasts every case is run with. "placed" is only run for a case with Events,
// with the placements refPlacements chooses.
func RefForecasts() map[string]RefForecastParams {
	return map[string]RefForecastParams{
		"daily":   {DurationDays: 60, Interval: "*-*-*", Samples: 100, GroupBy: string(GroupByNone)},
		"monthly": {DurationDays: 1000, Interval: "*-*-01", Samples: 100, GroupBy: string(GroupByNone)},
		"placed":  {DurationDays: 500, Interval: "*-*-15", Samples: 100, GroupBy: string(GroupByNone)},
	}
}

// ReferenceCase records the case of the Service's data as it is now, on the clock's today. It fails
// when a Forecast of data without uncertain values gives different points with different samples.
func (s *Service) ReferenceCase(ctx context.Context, name string) (RefCase, error) {
	taxLog := s.sweClient.RecordTaxData()
	rateLog := s.currencyClient.RecordRates()
	export, err := s.ExportData(ctx)
	if err != nil {
		return RefCase{}, err
	}
	c := RefCase{Name: name, Today: date.Today(), Export: export, Given: RefGiven{Forecasts: RefForecasts()}}
	c.Uncertain = hasUncertainValues(export)
	c.Expect = buildRefExpect(ctx, dbRefSource{s}, c.Today, c.Given, refOptions{uncertain: c.Uncertain, verify: true})
	if len(c.Expect.forecastDisagreement) > 0 {
		return RefCase{}, fmt.Errorf("the forecasts of %s are not reproducible: %s", name, strings.Join(c.Expect.forecastDisagreement, "; "))
	}
	c.Given.TransferAmounts, c.Given.TransferDays = c.Expect.transferAmounts, c.Expect.transferDays
	if placed, ok := c.Given.Forecasts["placed"]; ok {
		if placed.Placements = c.Expect.placements; placed.Placements == nil {
			delete(c.Given.Forecasts, "placed")
		} else {
			c.Given.Forecasts["placed"] = placed
		}
	}
	if c.Uncertain {
		c.Given.Forecasts = map[string]RefForecastParams{}
	}
	c.Given.Tax, c.Given.Rates = refTax(taxLog), refRates(rateLog)
	return c, nil
}

func refTax(log *swe.TaxDataLog) RefTax {
	tax := RefTax{TableNumbers: []RefTaxNumber{}, Tables: []RefTaxTable{}}
	for _, a := range log.Numbers {
		n := RefTaxNumber{Kommun: a.Key.Kommun, Forsamling: a.Key.Forsamling, Year: a.Key.Year, ChurchMember: a.Key.ChurchMember}
		if a.Err != nil {
			n.Error = a.Err.Error()
		} else {
			n.Number = ptr(a.Number)
		}
		tax.TableNumbers = append(tax.TableNumbers, n)
	}
	for _, a := range log.Tables {
		t := RefTaxTable{Number: a.Key.Number, Year: a.Key.Year}
		if a.Err != nil {
			t.Error = a.Err.Error()
		}
		t.Rows = refTaxRows(a.Rows)
		for name, rows := range refSharedTaxTables {
			if slices.Equal(rows, t.Rows) {
				t.Ref, t.Rows = name, nil
			}
		}
		tax.Tables = append(tax.Tables, t)
	}
	return tax
}

// refSharedTaxTables are the large Tax Tables that cases name by their file instead of repeating.
var refSharedTaxTables = map[string][][4]float64{}

// refTaxRows are a Tax Table's rows as a case gives them: from, to, 1 for a percentage row, tax.
func refTaxRows(rows []swe.TaxTableRow) [][4]float64 {
	var out [][4]float64
	for _, row := range rows {
		percent := 0.0
		if row.Percent {
			percent = 1
		}
		out = append(out, [4]float64{row.From, row.To, percent, row.Tax})
	}
	return out
}

func refRates(log *currency.RateLog) []RefRate {
	rates := []RefRate{}
	for _, a := range log.Answers {
		r := RefRate{From: a.From, To: a.To}
		if a.Err != nil {
			r.Error = a.Err.Error()
		} else {
			r.Rate = ptr(num(a.Rate))
		}
		rates = append(rates, r)
	}
	return rates
}

// hasUncertainValues reports whether the stored data holds a value that isn't fixed, or a lognormal
// growth model with a volatility: a Forecast of it isn't reproducible. A lognormal growth model with a
// fixed rate and no volatility is.
func hasUncertainValues(export Export) bool {
	fixed := func(row map[string]any, column string) bool {
		var v uncertain.Value
		text, _ := row[column].(string)
		return v.Decode(text) == nil && v.IsFixed()
	}
	for table, columns := range map[string][]string{
		"account_snapshot":  {"balance"},
		"growth_model":      {"annual_growth_rate"},
		"transfer_template": {"amount_fixed"},
		"salary_amount":     {"amount"},
		"bill_amount":       {"amount"},
	} {
		for _, row := range export.Tables[table] {
			for _, column := range columns {
				if !fixed(row, column) {
					return true
				}
			}
		}
	}
	for _, row := range export.Tables["growth_model"] {
		if row["model_type"] != GrowthModelLogNormal {
			continue
		}
		var v uncertain.Value
		text, _ := row["annual_volatility"].(string)
		if v.Decode(text) != nil || !v.IsFixed() || v.Fixed.Value != 0 {
			return true
		}
	}
	return false
}

// RefTestingT is the part of *testing.T the recorder uses.
type RefTestingT interface {
	Name() string
	Cleanup(func())
	Errorf(format string, args ...any)
}

// refUnstableTests are the tests that save their data in the order of a Go map, which is different in
// every run. The fixed clock gives IDs in the order they are asked for, so their stored data would not
// be the same twice. They have no case.
var refUnstableTests = map[string]string{
	"TestSalaryFormsPutASalaryAndItsPartsInAnEventInDaysAfterItsDate": refMapOrder,
	"TestTheDashboardAndTheAccountsPageShowTheSameNetWorth":           refMapOrder,
}

const refMapOrder = "the test saves its data in the order of a Go map, so the IDs are not the same in every run"

var refOut struct {
	sync.Mutex
	file    *os.File
	skipped *os.File
	names   map[string]int
}

// RecordReferenceCase records the case of the Service's data when the test t ends, before the
// database closes: call it after the cleanup that closes it is registered. It starts the fixed clock's
// times and IDs over, now and after recording, so a test's case doesn't depend on the tests before it.
// A test that closed its database itself has no case: it is listed in the file of skipped tests.
// Without RefOutEnv and a fixed clock it does nothing.
func RecordReferenceCase(t RefTestingT, s *Service) {
	dir := os.Getenv(RefOutEnv)
	if dir == "" || !clock.Fixed() {
		return
	}
	clock.Restart(1)
	if reason, ok := refUnstableTests[t.Name()]; ok {
		if err := noteSkippedRefCase(dir, t.Name(), reason); err != nil {
			t.Errorf("noting the skipped reference case: %v", err)
		}
		return
	}
	t.Cleanup(func() {
		defer clock.Restart(1)
		if err := s.db.PingContext(context.Background()); err != nil {
			if err := noteSkippedRefCase(dir, t.Name(), "the test closed its database before it ended: "+err.Error()); err != nil {
				t.Errorf("noting the skipped reference case: %v", err)
			}
			return
		}
		if err := WriteReferenceCase(dir, t.Name(), s); err != nil {
			t.Errorf("recording the reference case: %v", err)
		}
	})
}

// WriteReferenceCase records the case of the Service's data as name and adds it to the file of raw
// cases in dir. A name used before gets "#2", "#3" and so on.
func WriteReferenceCase(dir, name string, s *Service) error {
	refOut.Lock()
	defer refOut.Unlock()
	if refOut.names == nil {
		refOut.names = make(map[string]int)
	}
	refOut.names[name]++
	if n := refOut.names[name]; n > 1 {
		name = fmt.Sprintf("%s#%d", name, n)
	}
	c, err := s.ReferenceCase(context.Background(), name)
	if err != nil {
		return err
	}
	line, err := json.Marshal(c)
	if err != nil {
		return fmt.Errorf("encoding the reference case: %w", err)
	}
	if refOut.file == nil {
		path := filepath.Join(dir, "raw-"+filepath.Base(os.Args[0])+".jsonl")
		if refOut.file, err = os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644); err != nil {
			return err
		}
	}
	_, err = refOut.file.Write(append(line, '\n'))
	return err
}

// noteSkippedRefCase adds the test name and why it has no case to the file of skipped tests in dir.
func noteSkippedRefCase(dir, name, reason string) error {
	refOut.Lock()
	defer refOut.Unlock()
	if refOut.skipped == nil {
		path := filepath.Join(dir, "skipped-"+filepath.Base(os.Args[0])+".jsonl")
		var err error
		if refOut.skipped, err = os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644); err != nil {
			return err
		}
	}
	line, err := json.Marshal(map[string]string{"name": name, "reason": reason})
	if err != nil {
		return err
	}
	_, err = refOut.skipped.Write(append(line, '\n'))
	return err
}

// SkipReferenceCase notes that the test t has no case, and why, in the file of skipped tests.
func SkipReferenceCase(t RefTestingT, reason string) {
	dir := os.Getenv(RefOutEnv)
	if dir == "" || !clock.Fixed() {
		return
	}
	if err := noteSkippedRefCase(dir, t.Name(), reason); err != nil {
		t.Errorf("noting the skipped reference case: %v", err)
	}
}
