package model

// Not part of pefigo: dumps what loadForecast hands to finance.RunForecast, and what comes out, for
// the recorded reference cases. Made for the pefi port.

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"testing"

	"github.com/SimonSchneider/goslu/clock"
	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/finance"
	"github.com/SimonSchneider/pefigo/pkg/swe"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

type dumpValue struct {
	Text     string   `json:"text,omitempty"`
	Constant *float64 `json:"constant,omitempty"`
	// Unknown is a mapped value whose samples differ.
	Unknown bool `json:"unknown,omitempty"`
}

func dumpOf(v uncertain.Value) *dumpValue {
	if !v.Valid() {
		return nil
	}
	if text, err := v.Encode(); err == nil {
		return &dumpValue{Text: text}
	}
	a := v.Sample(uncertain.NewConfig(1, 1))
	b := v.Sample(uncertain.NewConfig(2, 1))
	c := v.Sample(uncertain.NewConfig(3, 1))
	if a == b && b == c {
		return &dumpValue{Constant: &a}
	}
	return &dumpValue{Unknown: true}
}

func dumpDay(d date.Date) string { return d.String() }
func dumpEnd(d *date.Date) *string {
	if d == nil {
		return nil
	}
	s := d.String()
	return &s
}

func dumpGrowth(g finance.GrowthModel, start, end date.Date) (any, error) {
	switch m := g.(type) {
	case nil:
		return nil, nil
	case *finance.GrowthCombined:
		models := make([]any, 0)
		for _, inner := range m.Growths {
			switch im := inner.(type) {
			case *finance.FixedGrowth:
				models = append(models, map[string]any{"kind": "fixed", "start": dumpDay(im.StartDate), "end": dumpEnd(im.EndDate), "annualRate": dumpOf(im.AnnualRate)})
			case *finance.LogNormalGrowth:
				models = append(models, map[string]any{"kind": "lognormal", "start": dumpDay(im.StartDate), "end": dumpEnd(im.EndDate), "annualRate": dumpOf(im.AnnualRate), "annualVolatility": dumpOf(im.AnnualVolatility)})
			default:
				return nil, fmt.Errorf("growth %T", inner)
			}
		}
		return map[string]any{"kind": "models", "models": models}, nil
	case *finance.StartupGrowth:
		if m == nil {
			return nil, nil
		}
		rounds, changes, options := make([]any, 0), make([]any, 0), make([]any, 0)
		for _, day := range slices.Sorted(mapKeys(m.InvestmentRounds)) {
			r := m.InvestmentRounds[day]
			rounds = append(rounds, map[string]any{"day": dumpDay(day), "preMoneyValuation": dumpOf(r.PreMoneyValuation), "preMoneyShares": dumpOf(r.PreMoneyShares), "investment": dumpOf(r.Investment)})
		}
		for _, day := range slices.Sorted(mapKeys(m.ShareChanges)) {
			for _, c := range m.ShareChanges[day] {
				changes = append(changes, map[string]any{"day": dumpDay(day), "deltaShares": dumpOf(c.DeltaShares), "totalPrice": dumpOf(c.TotalPrice), "cashAccountId": c.CashAccountID})
			}
		}
		for _, day := range slices.Sorted(mapKeys(m.Options)) {
			for _, o := range m.Options[day] {
				options = append(options, map[string]any{"day": dumpDay(day), "strikePricePerShare": dumpOf(o.StrikePricePerShare), "numShares": dumpOf(o.NumShares), "sourceAccountId": o.SourceAccountID})
			}
		}
		return map[string]any{"kind": "startup", "totalShares": dumpOf(m.TotalShares), "ownedShares": dumpOf(m.OwnedShares), "valuation": dumpOf(m.Valuation), "taxRate": dumpOf(m.TaxRate),
			"discountFactor": dumpOf(m.DiscountFactor), "purchasePricePerShare": dumpOf(m.PurchasePricePerShare), "rounds": rounds, "shareChanges": changes, "options": options}, nil
	}
	return nil, fmt.Errorf("growth %T", g)
}

func dumpTax(t finance.TaxModel, start, end date.Date) (any, error) {
	if t == nil {
		return nil, nil
	}
	isk, ok := t.(*swe.ISKTax)
	if !ok {
		return nil, fmt.Errorf("tax %T", t)
	}
	// The parameters on every day the forecast can ask for, as the days they change on.
	rows := make([]any, 0)
	var last swe.ISKParams
	first := start.Add(-800 * date.Day)
	for day := first; !day.After(end); day = day.Add(date.Day) {
		p := isk.ParamsFunc(day)
		if day == first || p != last {
			from := dumpDay(day)
			if day == first {
				from = "0001-01-01"
			}
			rows = append(rows, map[string]any{"from": from, "schablonRanta": num(p.SchablonRanta), "fribelopp": num(p.Fribelopp)})
			last = p
		}
	}
	return rows, nil
}

func dumpRun(start, end date.Date, interval date.Cron, entities []finance.Entity, transfers []finance.TransferTemplate) (map[string]any, error) {
	accounts := make([]any, 0, len(entities))
	for _, e := range entities {
		snapshots := make([]any, 0, len(e.Snapshots))
		for _, s := range e.Snapshots {
			snapshots = append(snapshots, map[string]any{"day": dumpDay(s.Date), "balance": dumpOf(s.Balance)})
		}
		growth, err := dumpGrowth(e.GrowthModel, start, end)
		if err != nil {
			return nil, err
		}
		tax, err := dumpTax(e.TaxModel, start, end)
		if err != nil {
			return nil, err
		}
		a := map[string]any{"id": e.ID, "snapshots": snapshots}
		if e.BalanceLimit.Upper.Valid() {
			a["upperLimit"] = dumpOf(e.BalanceLimit.Upper)
		}
		if growth != nil {
			a["growth"] = growth
		}
		if e.CashFlow != nil {
			a["cashFlow"] = map[string]any{"frequency": string(e.CashFlow.Frequency), "destinationId": e.CashFlow.DestinationID}
		}
		if tax != nil {
			a["isk"] = tax
		}
		accounts = append(accounts, a)
	}
	ts := make([]any, 0, len(transfers))
	for _, t := range transfers {
		var amount any
		switch t.AmountType {
		case finance.AmountFixed:
			amount = map[string]any{"kind": "fixed", "amount": dumpOf(t.AmountFixed.Amount)}
		case finance.AmountPercent:
			amount = map[string]any{"kind": "percent", "percent": num(t.AmountPercent.Percent)}
		default:
			return nil, fmt.Errorf("amount type %v", t.AmountType)
		}
		ts = append(ts, map[string]any{"id": t.ID, "fromAccountId": t.FromAccountID, "toAccountId": t.ToAccountID, "amount": amount, "priority": strconv.FormatInt(t.Priority, 10),
			"recurrence": string(t.Recurrence), "from": dumpDay(t.EffectiveFrom), "to": dumpEnd(t.EffectiveTo), "enabled": t.Enabled})
	}
	return map[string]any{"start": dumpDay(start), "end": dumpDay(end), "interval": string(interval), "accounts": accounts, "transfers": ts}, nil
}

// TestDumpEngine writes one line per forecast of every recorded case without uncertain values to
// PEFI_ENGINE_DUMP: the engine's input, and the points pefigo gives.
func TestDumpEngine(t *testing.T) {
	dir := os.Getenv(RefCasesEnv)
	out := os.Getenv("PEFI_ENGINE_DUMP")
	if dir == "" || out == "" {
		t.Skip("not set")
	}
	files, _ := filepath.Glob(filepath.Join(dir, "*.jsonl"))
	sort.Strings(files)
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
	lines, skipped := 0, 0
	for _, file := range files {
		f, err := os.Open(file)
		if err != nil {
			t.Fatal(err)
		}
		scanner := bufio.NewScanner(f)
		scanner.Buffer(nil, 64<<20)
		for scanner.Scan() {
			var c struct {
				Name      string    `json:"name"`
				Today     date.Date `json:"today"`
				Uncertain bool      `json:"uncertain"`
				Export    Export    `json:"export"`
				Given     RefGiven  `json:"given"`
				Expect    struct {
					Forecasts map[string]json.RawMessage `json:"forecasts"`
				} `json:"expect"`
			}
			if err := json.Unmarshal(scanner.Bytes(), &c); err != nil {
				t.Fatalf("%s: %v", file, err)
			}
			if c.Uncertain {
				continue
			}
			src, err := newPlainRefSource(c.Export, c.Given, readRef)
			if err != nil {
				skipped++
				continue
			}
			if err := clock.Set(c.Today.String()); err != nil {
				t.Fatal(err)
			}
			for _, name := range slices.Sorted(mapKeys(c.Given.Forecasts)) {
				if _, ok := c.Expect.Forecasts[name]; !ok {
					continue
				}
				params := c.Given.Forecasts[name]
				var input map[string]any
				var dumpErr error
				runs := 0
				finance.OnRun = func(ucfg *uncertain.Config, start, end date.Date, interval date.Cron, entities []finance.Entity, transfers []finance.TransferTemplate) {
					runs++
					input, dumpErr = dumpRun(start, end, interval, entities, transfers)
				}
				run, err := runRefForecast(t.Context(), src, params.predictionParams(params.Samples))
				finance.OnRun = nil
				if err != nil || runs == 0 {
					// A forecast that fails, or has no Forecast Start: the engine never runs.
					skipped++
					continue
				}
				if dumpErr != nil || runs != 1 {
					t.Fatalf("%s %s: %v, %d runs", c.Name, name, dumpErr, runs)
				}
				line, err := json.Marshal(map[string]any{"case": c.Name, "forecast": name, "samples": params.Samples, "input": input, "expect": map[string]any{"days": run.Days, "accounts": run.Accounts}})
				if err != nil {
					t.Fatal(err)
				}
				bw.Write(line)
				bw.WriteByte('\n')
				lines++
			}
		}
		f.Close()
	}
	t.Logf("%d forecasts dumped, %d not run", lines, skipped)
}
