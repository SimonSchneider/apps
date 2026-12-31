package finance

// This file is part of the pefi reference recorder, not of pefigo. It writes the vectors of growth
// models and of Startup Shares.

import (
	"math/rand/v2"
	"sort"
	"testing"

	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/refvec"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

func refDay(s string) date.Date {
	d, err := date.ParseDate(s)
	if err != nil {
		panic(err)
	}
	return d
}

func TestReferenceVectorsGrowth(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	cfg := uncertain.NewConfig(0, 100)
	today := refDay("2026-06-15")
	fixedGrowth := func(balance, rate float64) float64 {
		growth := (&FixedGrowth{AnnualRate: uncertain.NewFixed(rate)}).Apply(cfg, today, nil, uncertain.NewFixed(balance))
		if !growth.IsFixed() {
			t.Fatalf("the growth of a fixed balance at a fixed rate is %s", growth.Distribution)
		}
		return growth.Fixed.Value
	}
	balances := []float64{0, 1, 100, 1000, 12345.67, 100000, 250000.5, 1e6, 3333333.33, -50000, -1234567.89, 1e9}
	rates := []float64{0, 0.01, 0.025, 0.035, 0.05, 0.07, 0.085, 0.12, 1, -0.02, -0.5, -1, 0.0001}
	var daily [][]refvec.Num
	for _, balance := range balances {
		for _, rate := range rates {
			daily = append(daily, refvec.Nums(balance, rate, fixedGrowth(balance, rate)))
		}
	}

	type compoundVector struct {
		Balance  refvec.Num   `json:"balance"`
		Rate     refvec.Num   `json:"annual_rate"`
		Days     []int        `json:"days"`
		Balances []refvec.Num `json:"balances"`
	}
	days := []int{1, 2, 3, 7, 30, 31, 59, 90, 181, 364, 365, 366, 730, 1000, 3650}
	var compounded []compoundVector
	for _, c := range [][2]float64{{100000, 0.07}, {100000, 0.05}, {12345.67, 0.035}, {1e6, 0.12}, {250000.5, -0.02}, {-1234567.89, 0.045}, {100, 1}, {5000, 0}} {
		v := compoundVector{Balance: refvec.Num(c[0]), Rate: refvec.Num(c[1]), Days: days}
		balance, next := c[0], 0
		for day := 1; next < len(days); day++ {
			balance += fixedGrowth(balance, c[1])
			if day == days[next] {
				v.Balances = append(v.Balances, refvec.Num(balance))
				next++
			}
		}
		compounded = append(compounded, v)
	}

	type logNormalVector struct {
		Balance refvec.Num `json:"balance"`
		Rate    refvec.Num `json:"annual_rate"`
		Growth  refvec.Num `json:"growth"`
		Mean100 refvec.Num `json:"mean_of_100"`
		Mean137 refvec.Num `json:"mean_of_137"`
	}
	var logNormal []logNormalVector
	for _, balance := range []float64{1000, 12345.67, 100000, 250000.5, -50000} {
		for _, rate := range []float64{0, 0.01, 0.035, 0.07, 0.12, -0.02} {
			v := logNormalVector{Balance: refvec.Num(balance), Rate: refvec.Num(rate)}
			for _, samples := range []int64{100, 137} {
				cfg := uncertain.NewConfig(0, samples)
				growth := (&LogNormalGrowth{AnnualRate: uncertain.NewFixed(rate), AnnualVolatility: uncertain.NewFixed(0)}).Apply(cfg, today, nil, uncertain.NewFixed(balance))
				if growth.Distribution != uncertain.DistEmpirical || int64(len(growth.Samples)) != samples {
					t.Fatalf("the lognormal growth is %s with %d samples", growth.Distribution, len(growth.Samples))
				}
				for _, sample := range growth.Samples {
					if sample != growth.Samples[0] {
						t.Fatalf("the lognormal growth without volatility has different samples")
					}
				}
				v.Growth = refvec.Num(growth.Samples[0])
				if samples == 100 {
					v.Mean100 = refvec.Num(growth.Mean())
				} else {
					v.Mean137 = refvec.Num(growth.Mean())
				}
			}
			logNormal = append(logNormal, v)
		}
	}

	type combinedVector struct {
		Models [][]*date.Date `json:"models"`
		Days   []date.Date    `json:"days"`
		Active []int          `json:"active"`
	}
	end := func(s string) *date.Date {
		d := refDay(s)
		return &d
	}
	start := end
	var combined []combinedVector
	for _, models := range [][][]*date.Date{
		{{start("2026-01-01"), nil}},
		{{start("2026-01-01"), end("2026-03-01")}},
		{{start("2026-01-01"), nil}, {start("2026-02-01"), nil}},
		{{start("2026-02-01"), nil}, {start("2026-01-01"), nil}},
		{{start("2026-01-01"), nil}, {start("2026-02-01"), end("2026-03-01")}},
		{{start("2026-01-01"), end("2026-02-01")}, {start("2026-03-01"), nil}},
		{{start("2026-01-01"), nil}, {start("2026-01-01"), nil}},
		{{start("2026-01-01"), nil}, {start("2026-01-01"), end("2026-02-01")}},
		{{start("2026-01-01"), end("2026-02-01")}, {start("2026-01-01"), nil}},
		{{start("2026-02-01"), end("2026-02-01")}, {start("2026-01-01"), nil}},
		{{start("2026-01-01"), nil}, {start("2026-01-15"), end("2026-04-01")}, {start("2026-02-01"), end("2026-03-01")}},
		{},
	} {
		v := combinedVector{Models: models, Active: []int{}}
		growths := make([]GrowthModel, len(models))
		for i, m := range models {
			growths[i] = &FixedGrowth{TimeFrameGrowth: TimeFrameGrowth{StartDate: *m[0], EndDate: m[1]}, AnnualRate: uncertain.NewFixed(0.01 * float64(i+1))}
		}
		// NewGrowthCombined sorts what it is given, so the models are found again by their rates.
		g := NewGrowthCombined(append([]GrowthModel(nil), growths...)...)
		for _, s := range []string{"2025-12-31", "2026-01-01", "2026-01-14", "2026-01-15", "2026-01-31", "2026-02-01", "2026-02-28", "2026-03-01", "2026-03-31", "2026-04-01", "2027-01-01"} {
			day := refDay(s)
			v.Days = append(v.Days, day)
			active := -1
			if g.IsActiveOn(day) {
				growth := g.Apply(cfg, day, nil, uncertain.NewFixed(1000)).Mean()
				for i := range growths {
					if growth == fixedGrowth(1000, 0.01*float64(i+1)) {
						active = i
					}
				}
				if active < 0 {
					t.Fatalf("no model gives the growth %v", growth)
				}
			}
			v.Active = append(v.Active, active)
		}
		combined = append(combined, v)
	}

	type appliesVector struct {
		Start   date.Date  `json:"start"`
		End     *date.Date `json:"end"`
		Day     date.Date  `json:"day"`
		Applies bool       `json:"applies"`
	}
	var applies []appliesVector
	for _, c := range [][3]string{
		{"2026-01-01", "", "2025-12-31"}, {"2026-01-01", "", "2026-01-01"}, {"2026-01-01", "", "2030-01-01"},
		{"2026-01-01", "2026-02-01", "2025-12-31"}, {"2026-01-01", "2026-02-01", "2026-01-01"}, {"2026-01-01", "2026-02-01", "2026-01-31"},
		{"2026-01-01", "2026-02-01", "2026-02-01"}, {"2026-01-01", "2026-02-01", "2026-02-02"},
		{"2026-01-01", "2026-01-01", "2026-01-01"}, {"2026-01-01", "2026-01-02", "2026-01-01"}, {"2026-01-01", "2025-12-01", "2025-12-15"}, {"2026-01-01", "2025-12-01", "2026-01-01"},
	} {
		v := appliesVector{Start: refDay(c[0]), Day: refDay(c[2])}
		if c[1] != "" {
			v.End = end(c[1])
		}
		v.Applies = AppliesOn(v.Start, v.End, v.Day)
		applies = append(applies, v)
	}

	err := refvec.Write("growth", "Growth models (pkg/finance): what a balance grows by on one day.",
		refvec.Section{Name: "fixed_daily", About: "FixedGrowth.Apply as [balance, annual rate, growth of the day]: the balance times ((1 + rate) to the power of 1/365, minus 1).", Vectors: daily},
		refvec.Section{Name: "fixed_compounded", About: "The balance after each of days, when every day adds that day's fixed growth of the balance so far.", Vectors: compounded},
		refvec.Section{Name: "lognormal_without_volatility", About: "LogNormalGrowth.Apply with a fixed rate and volatility 0. growth is the growth of the day, which every sample is: the balance times (e to the power of rate/365, minus 1). The answer is an empirical value with as many samples as the Forecast has. mean_of_100 and mean_of_137 are its Mean with that many samples, which is not always growth.", Vectors: logNormal},
		refvec.Section{Name: "combined", About: "An account with several growth models (GrowthCombined). models are [start, end], end null for none. active is, for each of days, the model that applies, counted from 0 in the order given, or -1 for none: the one that starts last among those the day is in, and of two with the same start the one given last.", Vectors: combined},
		refvec.Section{Name: "applies_on", About: "AppliesOn: something with a Start Date and maybe an End Date applies from the start up to, but not on, the end.", Vectors: applies},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func TestReferenceVectorsStartupShares(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type round struct {
		Valuation      refvec.Num `json:"valuation"`
		PreMoneyShares refvec.Num `json:"pre_money_shares"`
		Investment     refvec.Num `json:"investment"`
	}
	type change struct {
		DeltaShares refvec.Num `json:"delta_shares"`
		TotalPrice  refvec.Num `json:"total_price"`
		CashAccount string     `json:"cash_account,omitempty"`
	}
	type option struct {
		Shares        refvec.Num `json:"shares"`
		Strike        refvec.Num `json:"strike_price_per_share"`
		SourceAccount string     `json:"source_account"`
	}
	type state struct {
		TotalShares           refvec.Num            `json:"total_shares"`
		OwnedShares           refvec.Num            `json:"owned_shares"`
		Valuation             refvec.Num            `json:"valuation"`
		PurchasePricePerShare refvec.Num            `json:"purchase_price_per_share"`
		PricePerShare         refvec.Num            `json:"price_per_share"`
		Balance               refvec.Num            `json:"balance"`
		Growth                refvec.Num            `json:"growth"`
		Cash                  map[string]refvec.Num `json:"cash,omitempty"`
	}
	type step struct {
		Round   *round   `json:"round,omitempty"`
		Changes []change `json:"changes,omitempty"`
		Options []option `json:"options,omitempty"`
		After   state    `json:"after"`
	}
	type scenario struct {
		Name     string     `json:"name"`
		TaxRate  refvec.Num `json:"tax_rate"`
		Discount refvec.Num `json:"discount_factor"`
		Start    state      `json:"start"`
		Steps    []step     `json:"steps"`
	}
	fixed := uncertain.NewFixed
	cfg := uncertain.NewConfig(0, 100)
	run := func(name string, taxRate, discount float64, start [4]float64, steps []step) scenario {
		g := &StartupGrowth{
			TotalShares: fixed(start[0]), OwnedShares: fixed(start[1]), Valuation: fixed(start[2]), PurchasePricePerShare: fixed(start[3]),
			TaxRate: fixed(taxRate), DiscountFactor: fixed(discount),
			InvestmentRounds: map[date.Date]StartupGrowthInvestmentRound{}, ShareChanges: map[date.Date][]StartupGrowthShareChange{}, Options: map[date.Date][]StartupGrowthOption{},
		}
		read := func(growth float64, cash map[string]refvec.Num) state {
			return state{
				TotalShares: refvec.Num(g.TotalShares.Mean()), OwnedShares: refvec.Num(g.OwnedShares.Mean()), Valuation: refvec.Num(g.Valuation.Mean()),
				PurchasePricePerShare: refvec.Num(g.PurchasePricePerShare.Mean()), PricePerShare: refvec.Num(g.pricePerShare(cfg).Mean()),
				Balance: refvec.Num(g.Balance(cfg).Mean()), Growth: refvec.Num(growth), Cash: cash,
			}
		}
		s := scenario{Name: name, TaxRate: refvec.Num(taxRate), Discount: refvec.Num(discount), Start: read(0, nil)}
		day := refDay("2026-01-01")
		for _, st := range steps {
			day++
			if st.Round != nil {
				g.InvestmentRounds[day] = StartupGrowthInvestmentRound{PreMoneyValuation: fixed(float64(st.Round.Valuation)), PreMoneyShares: fixed(float64(st.Round.PreMoneyShares)), Investment: fixed(float64(st.Round.Investment))}
			}
			var moves []moneyMove
			entities := map[string]*ModeledEntity{}
			entity := func(id string) {
				if _, ok := entities[id]; !ok && id != "" {
					entities[id] = &ModeledEntity{Entity: Entity{ID: id}, balance: fixed(0), moved: &moves}
				}
			}
			for _, c := range st.Changes {
				entity(c.CashAccount)
				g.ShareChanges[day] = append(g.ShareChanges[day], StartupGrowthShareChange{DeltaShares: fixed(float64(c.DeltaShares)), TotalPrice: fixed(float64(c.TotalPrice)), CashAccountID: c.CashAccount})
			}
			for _, o := range st.Options {
				entity(o.SourceAccount)
				g.Options[day] = append(g.Options[day], StartupGrowthOption{StrikePricePerShare: fixed(float64(o.Strike)), NumShares: fixed(float64(o.Shares)), SourceAccountID: o.SourceAccount})
			}
			before := g.Balance(cfg)
			growth := g.Apply(cfg, day, entities, before)
			settleMoves(cfg, moves)
			var cash map[string]refvec.Num
			ids := make([]string, 0, len(entities))
			for id := range entities {
				ids = append(ids, id)
			}
			sort.Strings(ids)
			for _, id := range ids {
				if cash == nil {
					cash = map[string]refvec.Num{}
				}
				cash[id] = refvec.Num(entities[id].balance.Mean())
			}
			st.After = read(growth.Mean(), cash)
			s.Steps = append(s.Steps, st)
		}
		return s
	}
	buy := func(shares, price float64, cash string) step {
		return step{Changes: []change{{DeltaShares: refvec.Num(shares), TotalPrice: refvec.Num(price), CashAccount: cash}}}
	}
	raise := func(valuation, shares, investment float64) step {
		return step{Round: &round{refvec.Num(valuation), refvec.Num(shares), refvec.Num(investment)}}
	}
	scenarios := []scenario{
		run("a round, a purchase, a round, a sale", 0.3, 1, [4]float64{}, []step{
			raise(1e6, 1000, 0), buy(100, 1000, "cash"), raise(4e6, 1000, 1e6), buy(-40, 20000, "cash"), buy(-60, 0, ""),
		}),
		run("purchases at different prices, then selling more than is owned", 0.25, 0.8, [4]float64{}, []step{
			raise(2e6, 10000, 500000), buy(100, 1000, ""), buy(300, 9000, "cash"), buy(50, 0, "cash"), buy(-200, 0, "cash"), buy(-500, 0, "cash"), buy(100, 4000, "cash"), buy(-100, 0, "cash"),
		}),
		run("shares owned before the Forecast Start", 0.3, 0.5, [4]float64{125000, 2500, 5e6, 12.5}, []step{
			buy(500, 30000, "cash"), raise(1e7, 125000, 2.5e6), buy(-1000, 0, "cash"), raise(5e6, 156250, 0), buy(-2000, 0, "cash"),
		}),
		run("options above and below their strike price", 0.3, 1, [4]float64{10000, 0, 1e6, 0}, []step{
			{Options: []option{{Shares: 500, Strike: 10, SourceAccount: "bridge"}}},
			{Options: []option{{Shares: 500, Strike: 100, SourceAccount: "bridge"}}},
			{Options: []option{{Shares: 500, Strike: 150, SourceAccount: "bridge"}, {Shares: 200, Strike: 20, SourceAccount: "other"}}},
			raise(4e6, 10700, 0),
			{Options: []option{{Shares: 500, Strike: 150, SourceAccount: "bridge"}}},
		}),
		run("several things on one day", 0.3, 0.8, [4]float64{}, []step{
			{Round: &round{3e6, 30000, 600000}, Changes: []change{{DeltaShares: 1000, TotalPrice: 50000, CashAccount: "b"}, {DeltaShares: 500, TotalPrice: 40000, CashAccount: "a"}}},
			{Changes: []change{{DeltaShares: -300, TotalPrice: 0, CashAccount: "a"}, {DeltaShares: 200, TotalPrice: 30000, CashAccount: "a"}, {DeltaShares: -100, TotalPrice: 0, CashAccount: "b"}}, Options: []option{{Shares: 100, Strike: 5, SourceAccount: "a"}}},
		}),
		run("rounds that are ignored, and no round at all", 0.3, 1, [4]float64{}, []step{
			buy(100, 1000, "cash"), raise(1e6, 0, 0), raise(0, 1000, 0), buy(-50, 0, "cash"), raise(1e6, 1000, 250000), buy(-50, 0, "cash"),
		}),
		run("a sale at a loss is not taxed", 0.3, 1, [4]float64{}, []step{
			raise(1e6, 1000, 0), buy(100, 200000, "cash"), buy(-50, 0, "cash"), raise(5e5, 1000, 0), buy(-50, 0, "cash"),
		}),
		run("no tax and no discount", 0, 1, [4]float64{}, []step{raise(1e6, 1000, 0), buy(100, 1000, "cash"), raise(2e6, 1000, 0), buy(-100, 0, "cash")}),
	}
	r := rand.New(rand.NewPCG(17, 29))
	for i := 0; i < 12; i++ {
		var steps []step
		shares, owned := float64(1000*(1+r.IntN(200))), 0.0
		for j := 0; j < 4+r.IntN(8); j++ {
			switch k := r.IntN(10); {
			case k < 3:
				steps = append(steps, raise(float64(1+r.IntN(400))*1e5, shares, float64(r.IntN(5))*2.5e5))
				shares = float64(int(shares * (1 + r.Float64()*0.3)))
			case k < 6:
				n := float64(100 * (1 + r.IntN(30)))
				owned += n
				steps = append(steps, buy(n, float64(int(n*r.Float64()*300)), []string{"", "cash", "cash"}[r.IntN(3)]))
			case k < 9:
				n := float64(int(owned * []float64{0.25, 0.5, 1, 1.5}[r.IntN(4)]))
				owned -= n
				steps = append(steps, buy(-n, 0, []string{"", "cash", "cash"}[r.IntN(3)]))
			default:
				steps = append(steps, step{Options: []option{{Shares: refvec.Num(100 * (1 + r.IntN(20))), Strike: refvec.Num(1 + r.IntN(150)), SourceAccount: "bridge"}}})
			}
		}
		scenarios = append(scenarios, run("made up "+string(rune('a'+i)), []float64{0, 0.25, 0.3}[r.IntN(3)], []float64{1, 0.8, 0.5}[r.IntN(3)], [4]float64{}, steps))
	}
	err := refvec.Write("startup_shares", "Startup Shares (pkg/finance StartupGrowth): what investment rounds, share changes and options do to the shares, their value and the accounts that pay or are paid.",
		refvec.Section{Name: "scenarios", About: "A Startup Share account that starts in start and has one step a day. A step is that day's round, share changes and options, applied in that order, and after is what the account is then: the shares there are and those owned, the valuation, the average purchase price per share, the price per share by the round in force, and the balance, which is the value of the owned shares after the discount and the tax on the gain. growth is what Apply answers: what the balance changed by, or 0 when nothing happened. cash is what each account that pays or is paid was moved that day, negative for paid out. A sale brings in the price per share of the day, without the discount, less the tax on its gain; its total_price is not used. An option is exercised only when a share is worth more than its strike price.", Vectors: scenarios},
	)
	if err != nil {
		t.Fatal(err)
	}
}
