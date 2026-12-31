package model

// Not part of pefigo: runs the forecasts of the recorded cases with uncertain values, with the
// entities taking their turns in the order given (finance.InOrder) and a known seed, and dumps the
// engine's input and what comes out. A forecast whose input can't be written down, because it holds
// a function, gets a digest of what came out instead. Made for the pefi port.

import (
	"bufio"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math"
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

// A forecast that isn't dumped: how much came out, a digest of all of it, and the last day's numbers.
type dumpDigest struct {
	Case     string `json:"case"`
	Forecast string `json:"forecast"`
	Days     int    `json:"days"`
	LastDay  string `json:"lastDay"`
	// Every series after the other, the total last: its means, its lower and its upper bounds, each
	// for every day. The digest is the SHA-256 of those numbers as 8 bytes each, the lowest first.
	Numbers int        `json:"numbers"`
	Digest  string     `json:"digest"`
	Last    []dumpLast `json:"last"`
}

type dumpLast struct {
	ID    string `json:"id"`
	Mean  num    `json:"mean"`
	Lower num    `json:"lower"`
	Upper num    `json:"upper"`
}

func digestOf(c, forecast string, rec *dumpRecorder) dumpDigest {
	d := dumpDigest{Case: c, Forecast: forecast, Days: len(rec.days), LastDay: rec.days[len(rec.days)-1].String()}
	hash := sha256.New()
	for _, s := range rec.series {
		for _, column := range [][]num{s.Mean, s.Lower, s.Upper} {
			for _, n := range column {
				hash.Write(binary.LittleEndian.AppendUint64(nil, math.Float64bits(float64(n))))
				d.Numbers++
			}
		}
		last := len(s.Mean) - 1
		d.Last = append(d.Last, dumpLast{ID: s.ID, Mean: s.Mean[last], Lower: s.Lower[last], Upper: s.Upper[last]})
	}
	d.Digest = hex.EncodeToString(hash.Sum(nil))
	return d
}

// One forecast to a line, so that a change shows as the lines it is in.
func writeDigests(path string, samples int, seed int64, digests []dumpDigest) error {
	var b strings.Builder
	head, _ := json.Marshal(samples)
	b.WriteString("{\n  \"samples\": " + string(head))
	head, _ = json.Marshal(seed)
	b.WriteString(",\n  \"seed\": " + string(head) + ",\n  \"forecasts\": [\n")
	for i, d := range digests {
		line, err := json.Marshal(d)
		if err != nil {
			return err
		}
		b.WriteString("    " + string(line))
		if i < len(digests)-1 {
			b.WriteString(",")
		}
		b.WriteString("\n")
	}
	b.WriteString("  ]\n}\n")
	return os.WriteFile(path, []byte(b.String()), 0o644)
}

func TestDumpUncertainEngine(t *testing.T) {
	dir := os.Getenv(RefCasesEnv)
	out := os.Getenv("PEFI_ENGINE_DUMP")
	digestsOut := os.Getenv("PEFI_ENGINE_DIGESTS")
	if dir == "" || out == "" || digestsOut == "" {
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
	var digests []dumpDigest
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
			// A run changes the shares a Startup Share account's model owns, so the second run starts
			// from a copy made before the first.
			startups := map[int]*finance.StartupGrowth{}
			finance.OnRun = func(_ *uncertain.Config, s, e date.Date, i date.Cron, es []finance.Entity, ts []finance.TransferTemplate) {
				runs++
				start, end, interval, entities, transfers = s, e, i, es, ts
				for k := range es {
					if growth, ok := es[k].GrowthModel.(*finance.StartupGrowth); ok {
						before := *growth
						startups[k] = &before
					}
				}
				input, err = dumpRun(s, e, i, es, ts)
			}
			_, runErr := runRefForecast(t.Context(), src, params.predictionParams(samples))
			finance.OnRun = nil
			if runErr != nil || runs != 1 || err != nil {
				skipped++
				continue
			}
			raw, _ := json.Marshal(input)
			// A mapped value of uncertain parts, such as an uncertain gross salary's net pay: a function,
			// which the input can't say. What comes out is digested instead.
			function := strings.Contains(string(raw), `"unknown"`)
			ucfg := uncertain.NewConfig(seed, samples)
			rec := &dumpRecorder{ucfg: ucfg}
			for i, e := range entities {
				// A tax model keeps what it saw of the year: the first run's must not be used again.
				if isk, ok := e.TaxModel.(*swe.ISKTax); ok {
					entities[i].TaxModel = &swe.ISKTax{ParamsFunc: isk.ParamsFunc}
				}
				if before, ok := startups[i]; ok {
					entities[i].GrowthModel = before
				}
				rec.ids = append(rec.ids, e.ID)
				rec.series = append(rec.series, dumpSeries{ID: e.ID})
			}
			rec.series = append(rec.series, dumpSeries{ID: "total"})
			if err := finance.RunForecast(t.Context(), ucfg, start, end, interval, entities, transfers, finance.CompositeRecorder{ReportRecorder: rec}); err != nil {
				t.Fatal(err)
			}
			if function {
				digests = append(digests, digestOf(c.Name, name, rec))
				continue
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
	if err := writeDigests(digestsOut, samples, seed, digests); err != nil {
		t.Fatal(err)
	}
	t.Logf("%d forecasts dumped, %d digested, %d not run", lines, len(digests), skipped)
}
