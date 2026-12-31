package model

// Not part of pefigo: runs the forecasts of the recorded cases with uncertain values, with the
// entities taking their turns in the order given (finance.InOrder) and a known seed, and dumps the
// engine's input and what comes out. Made for the pefi port.

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SimonSchneider/goslu/clock"
	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/finance"
	"github.com/SimonSchneider/pefigo/pkg/swe"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

type dumpSeries struct {
	ID    string `json:"id"`
	Mean  []num  `json:"balances"`
	Lower []num  `json:"lower"`
	Upper []num  `json:"upper"`
}

type dumpRecorder struct {
	ucfg   *uncertain.Config
	ids    []string
	days   []date.Date
	series []dumpSeries
}

func (r *dumpRecorder) OnReport(day date.Date, balances map[string]uncertain.Value) error {
	r.days = append(r.days, day)
	values := make([]uncertain.Value, len(r.ids))
	for i, id := range r.ids {
		values[i] = balances[id]
	}
	// As a Forecast by account and one in total do it, the total last.
	for i, v := range append(values, sumInOrder(r.ucfg, values)) {
		q := v.Quantiles()
		r.series[i].Mean = append(r.series[i].Mean, num(v.Mean()))
		r.series[i].Lower = append(r.series[i].Lower, num(q(0.1)))
		r.series[i].Upper = append(r.series[i].Upper, num(q(0.9)))
	}
	return nil
}

func TestDumpUncertainEngine(t *testing.T) {
	dir := os.Getenv(RefCasesEnv)
	out := os.Getenv("PEFI_ENGINE_DUMP")
	if dir == "" || out == "" {
		t.Skip("not set")
	}
	const samples, seed = 50, 7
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
	w, err := os.Create(out)
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()
	bw := bufio.NewWriterSize(w, 1<<20)
	defer bw.Flush()
	f, err := os.Open(filepath.Join(dir, "uncertain.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	finance.InOrder = true
	defer func() { finance.InOrder = false }()
	lines, skipped := 0, 0
	scanner := bufio.NewScanner(f)
	scanner.Buffer(nil, 64<<20)
	for scanner.Scan() {
		var c struct {
			Name   string    `json:"name"`
			Today  date.Date `json:"today"`
			Export Export    `json:"export"`
			Given  RefGiven  `json:"given"`
		}
		if err := json.Unmarshal(scanner.Bytes(), &c); err != nil {
			t.Fatal(err)
		}
		src, err := newPlainRefSource(c.Export, c.Given, readRef)
		if err != nil {
			skipped++
			continue
		}
		if err := clock.Set(c.Today.String()); err != nil {
			t.Fatal(err)
		}
		forecasts := RefForecasts()
		for _, name := range []string{"daily", "monthly"} {
			params := forecasts[name]
			var input map[string]any
			var start, end date.Date
			var interval date.Cron
			var entities []finance.Entity
			var transfers []finance.TransferTemplate
			runs := 0
			finance.OnRun = func(_ *uncertain.Config, s, e date.Date, i date.Cron, es []finance.Entity, ts []finance.TransferTemplate) {
				runs++
				start, end, interval, entities, transfers = s, e, i, es, ts
				input, err = dumpRun(s, e, i, es, ts)
			}
			_, runErr := runRefForecast(t.Context(), src, params.predictionParams(samples))
			finance.OnRun = nil
			if runErr != nil || runs != 1 || err != nil {
				skipped++
				continue
			}
			raw, _ := json.Marshal(input)
			if strings.Contains(string(raw), `"unknown"`) {
				// A mapped value of uncertain parts, such as an uncertain gross salary's net pay.
				skipped++
				continue
			}
			ucfg := uncertain.NewConfig(seed, samples)
			rec := &dumpRecorder{ucfg: ucfg}
			for i, e := range entities {
				// A tax model keeps what it saw of the year: the first run's must not be used again.
				if isk, ok := e.TaxModel.(*swe.ISKTax); ok {
					entities[i].TaxModel = &swe.ISKTax{ParamsFunc: isk.ParamsFunc}
				}
				rec.ids = append(rec.ids, e.ID)
				rec.series = append(rec.series, dumpSeries{ID: e.ID})
			}
			rec.series = append(rec.series, dumpSeries{ID: "total"})
			if err := finance.RunForecast(t.Context(), ucfg, start, end, interval, entities, transfers, finance.CompositeRecorder{ReportRecorder: rec}); err != nil {
				t.Fatal(err)
			}
			line, err := json.Marshal(map[string]any{"case": c.Name, "forecast": name, "samples": samples, "seed": seed, "input": input, "expect": map[string]any{"days": rec.days, "accounts": rec.series}})
			if err != nil {
				t.Fatal(err)
			}
			bw.Write(line)
			bw.WriteByte('\n')
			lines++
		}
	}
	t.Logf("%d forecasts dumped, %d not run", lines, skipped)
}
