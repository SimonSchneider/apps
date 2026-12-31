package model

// This file is part of the pefi reference recorder, not of pefigo. It makes up households, saves them
// through the Service like the app would, and records a reference case of each.

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/SimonSchneider/goslu/clock"
	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo"
	"github.com/SimonSchneider/pefigo/pkg/currency"
	"github.com/SimonSchneider/pefigo/pkg/swe"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
	"github.com/ncruces/go-sqlite3/vfs/memdb"
)

// The households that are generated: how many of each kind, and the days they are recorded on.
const (
	genSmall     = 72
	genLarge     = 6
	genUncertain = 18
)

var genTodays = []string{
	"2026-12-31", "2026-01-01", "2025-12-31", "2026-06-15", "2025-03-31", "2027-01-01",
	"2026-02-28", "2025-08-17", "2026-10-05", "2028-02-29", "2026-01-31", "2025-01-01",
}

// genTaxRates are four rows of Skatteverket's tax rates for 2025, in percent without and with the
// church fee. A Tax Table has the number of the rate rounded to a whole percent.
var genTaxRates = []struct {
	kommun, forsamling string
	without, with      float64
}{
	{"STOCKHOLM", "BROMMA FÖRSAMLING", 30.67, 31.44},
	{"DANDERYD", "DANDERYDS FÖRSAMLING", 30.923, 31.653},
	{"TÄBY", "TÄBY FÖRSAMLING", 30.223, 31.003},
	{"UPPLANDS VÄSBY", "EDS FÖRSAMLING", 32.093, 32.983},
}

// genSEK is what one of each currency costs in kronor, which the made-up exchange rates follow.
var genSEK = map[string]float64{"SEK": 1, "EUR": 11.23, "USD": 10.47, "GBP": 13.09}

var genCurrencies = []string{"SEK", "EUR", "USD", "GBP"}

// TestGenerateReferenceHouseholds records the generated households. It only runs when recording.
func TestGenerateReferenceHouseholds(t *testing.T) {
	dir := os.Getenv(RefOutEnv)
	if dir == "" || !clock.Fixed() {
		t.Skip(RefOutEnv + " and " + clock.Env + " are not both set")
	}
	defer func() {
		if err := clock.Set(os.Getenv(clock.Env)); err != nil {
			t.Fatal(err)
		}
		clock.Restart(1)
	}()
	taxData := genTaxData(t, dir)
	rates := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		from, to := r.URL.Query().Get("base"), r.URL.Query().Get("symbols")
		if genSEK[from] == 0 || genSEK[to] == 0 {
			http.Error(w, "unknown currency", http.StatusNotFound)
			return
		}
		fmt.Fprintf(w, `{"amount":1.0,"base":%q,"date":"2025-01-02","rates":{%q:%s}}`, from, to,
			strconv.FormatFloat(genSEK[from]/genSEK[to], 'g', -1, 64))
	}))
	defer rates.Close()

	record := func(name string, seed uint64, large, uncertain bool) {
		today := genTodays[seed%uint64(len(genTodays))]
		if err := clock.Set(today); err != nil {
			t.Fatal(err)
		}
		clock.Restart(seed)
		ctx := context.Background()
		s, err := Open(ctx, pefigo.StaticEmbeddedFS, "static/migrations", memdb.TestDB(t),
			WithSweOptions(swe.WithTaxData(taxData)), WithCurrencyOptions(currency.WithBaseURL(rates.URL)))
		if err != nil {
			t.Fatalf("%s: opening the database: %v", name, err)
		}
		defer s.DB().Close()
		h := &household{ctx: ctx, s: s, r: rand.New(rand.NewPCG(seed, 0x70656669)), today: date.Today(), large: large, uncertain: uncertain}
		h.build()
		if len(h.failed) > 0 {
			t.Errorf("%s: %d saves failed, the first: %s", name, len(h.failed), h.failed[0])
		}
		if err := WriteReferenceCase(dir, name, s); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	for seed := uint64(1); seed <= genSmall+genLarge; seed++ {
		record(fmt.Sprintf("generated/%d", seed), seed, seed > genSmall, false)
	}
	for seed := uint64(1001); seed <= 1000+genUncertain; seed++ {
		record(fmt.Sprintf("uncertain/%d", seed), seed, false, true)
	}
}

// genTaxData is the tax data the generated households are taxed with: the real Tax Table 31 of 2025
// from pefigo's own test data, and the Tax Table numbers of genTaxRates for 2025. It also writes the
// table to dir, for the packed cases to name instead of repeating it.
func genTaxData(t *testing.T, dir string) swe.MemoryTaxData {
	raw, err := os.ReadFile(filepath.Join("..", "..", "pkg", "swe", "testdata", "tax_table_31_2025.json"))
	if err != nil {
		t.Fatal(err)
	}
	var results []map[string]string
	if err := json.Unmarshal(raw, &results); err != nil {
		t.Fatal(err)
	}
	rows, err := swe.TaxTableRowsFromSkatteverket(results)
	if err != nil {
		t.Fatal(err)
	}
	data := swe.MemoryTaxData{
		TableNumbers: map[swe.TaxTableNumberKey]int{},
		Tables:       map[swe.TaxTableKey][]swe.TaxTableRow{{Number: 31, Year: "2025"}: rows},
	}
	for _, rate := range genTaxRates {
		for _, churchMember := range []bool{false, true} {
			percent := rate.without
			if churchMember {
				percent = rate.with
			}
			key := swe.TaxTableNumberKey{Kommun: rate.kommun, Forsamling: rate.forsamling, Year: "2025", ChurchMember: churchMember}
			data.TableNumbers[key] = int(math.Round(percent))
		}
	}
	table := struct {
		Number int          `json:"number"`
		Year   string       `json:"year"`
		Source string       `json:"source"`
		Rows   [][4]float64 `json:"rows"`
	}{Number: 31, Year: "2025", Source: "Skatteverket, as in pefigo's pkg/swe/testdata/tax_table_31_2025.json", Rows: refTaxRows(rows)}
	encoded, err := json.Marshal(table)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "tax_table_31_2025.json"), append(encoded, '\n'), 0o644); err != nil {
		t.Fatal(err)
	}
	refSharedTaxTables["refdata/tax_table_31_2025.json"] = table.Rows
	return data
}

// household is one made-up household being saved.
type household struct {
	ctx       context.Context
	s         *Service
	r         *rand.Rand
	today     date.Date
	large     bool
	uncertain bool

	types      []string
	categories []string
	events     []Event
	accounts   []string // not the Startup Share accounts
	loans      map[string]bool
	paydays    []Salary // the Salaries saved
	madeUnsure bool
	failed     []string
}

func (h *household) chance(p float64) bool { return h.r.Float64() < p }

// between is a whole number from lo to hi.
func (h *household) between(lo, hi int) int { return lo + h.r.IntN(hi-lo+1) }

// count is how many of something a household has: from lo to hi, or to largeHi for a large one.
func (h *household) count(lo, hi, largeLo, largeHi int) int {
	if h.large {
		return h.between(largeLo, largeHi)
	}
	return h.between(lo, hi)
}

func pickOf[T any](h *household, of []T) T { return of[h.r.IntN(len(of))] }

// day is a day from lo to hi days after today.
func (h *household) day(lo, hi int) date.Date {
	return h.today.Add(date.Duration(h.between(lo, hi)) * date.Day)
}

// money is an amount from lo to hi: mostly round, sometimes with öre.
func (h *household) money(lo, hi float64) float64 {
	v := lo + h.r.Float64()*(hi-lo)
	switch h.r.IntN(5) {
	case 0:
		return math.Round(v*100) / 100
	case 1:
		return math.Round(v)
	default:
		return math.Round(v/100) * 100
	}
}

// value is v as a stored value: fixed, or in a household with uncertain values sometimes not.
func (h *household) value(v float64) uncertain.Value {
	if !h.uncertain || !h.chance(0.35) {
		return uncertain.NewFixed(v)
	}
	h.madeUnsure = true
	spread := math.Max(math.Abs(v)*0.15, 0.01)
	if h.chance(0.5) {
		return uncertain.NewUniform(v-spread, v+spread)
	}
	return uncertain.NewNormal(v, spread)
}

func (h *household) account() string { return pickOf(h, h.accounts) }

func (h *household) category() *string {
	if len(h.categories) == 0 || h.chance(0.4) {
		return nil
	}
	id := pickOf(h, h.categories)
	return &id
}

// keep notes a save that failed. The generator only makes what the Service accepts, so none should.
func (h *household) keep(what string, err error) {
	if err != nil {
		h.failed = append(h.failed, what+": "+err.Error())
	}
}

// dating is how an entry gives a date: on its own, or in an Event as an offset or as a date.
type dating struct {
	eventID       string
	day           date.Date
	offset        *date.Duration
	offsetEventID string
}

// dated is a date from lo to hi days after today, for an entry that is in an Event with chance
// inEvent. In an Event the date is sometimes given as days after it, before it or on it, sometimes
// after another Event, and sometimes as a date.
func (h *household) dated(inEvent float64, lo, hi int) dating {
	if len(h.events) == 0 || !h.chance(inEvent) {
		return dating{day: h.day(lo, hi)}
	}
	ev := pickOf(h, h.events)
	d := dating{eventID: ev.ID}
	switch h.r.IntN(5) {
	case 0:
		d.day = h.day(lo, hi)
	case 1:
		d.offset = genDays(0)
	case 2:
		d.offset = genDays(-int64(h.between(1, 200)))
	default:
		d.offset = genDays(int64(h.between(1, 500)))
	}
	if d.offset != nil && len(h.events) > 1 && h.chance(0.25) {
		d.offsetEventID = pickOf(h, h.events).ID
	}
	return d
}

// later is a date from lo to hi days after d, given the way d was.
func (h *household) later(d dating, lo, hi int) (date.Date, *date.Duration) {
	n := date.Duration(h.between(lo, hi)) * date.Day
	if d.offset != nil {
		return 0, genDays(int64((*d.offset + n) / date.Day))
	}
	return d.day.Add(n), nil
}

func genDays(n int64) *date.Duration {
	d := date.Duration(n) * date.Day
	return &d
}

var (
	genRecurrences = []date.Cron{
		"*-*-25", "*-*-25", "*-*-01", "*-*-01", "*-*-28", "*-*-29", "*-*-30", "*-*-31", "*-*/2-15", "*-*/3-01",
		"*-01-01", "*-06-30", "*/2-03-10", "*-*-*/7", "*-*-*/14", "*-02-29", "*-*-*",
	}
	genAccountNames = []string{
		"Lönekonto", "Sparkonto", "Buffert", "Aktiedepå", "Bolån", "Semester", "Pension", "Barnspar", "Kreditkort",
		"Räkningar", "Fonder", "Billån", "Matkonto", "Renovering", "Tjänstepension", "Resor", "CSN", "Kontanter",
	}
	genLoanNames   = map[string]bool{"Bolån": true, "Kreditkort": true, "Billån": true, "CSN": true}
	genColors      = []string{"#2563eb", "#16a34a", "#dc2626", "#d97706", "#7c3aed", "#0891b2", ""}
	genCategories  = []string{"Boende", "Mat", "Transport", "Nöje", "Sparande", "Barn", "Försäkring", "Lön"}
	genBillNames   = []string{"Hyra", "El", "Bredband", "Hemförsäkring", "Mobil", "Streaming", "Gym", "Bilförsäkring", "Förskola", "Tidning"}
	genEventNames  = []string{"Barn", "Flytt", "Nytt jobb", "Bilköp", "Exit", "Pension", "Renovering"}
	genTransfers   = []string{"Sparande", "Mat", "Amortering", "Ränta", "Buffert", "Fickpengar", "Resa", "Bonus", "Gåva", "Bil"}
	genSalaryNames = []string{"Lön A", "Lön B", "Extrajobb", "Konsultarvode"}
)

func (h *household) build() {
	ctx := h.ctx
	// Settings.
	if h.chance(0.5) {
		code := "SEK"
		if h.chance(0.45) {
			code = pickOf(h, genCurrencies)
		}
		h.keep("default currency", h.s.SetDefaultCurrency(ctx, code))
	}
	if h.chance(0.45) {
		inp := ForecastSettingsInput{
			Interval:  pickOf(h, []date.Cron{"", "*-*-01", "*-*-*", "*-*/3-01"}),
			StartDays: pickOf(h, []date.Cron{"", "*-*-01", "*-*-25", "*-*-*", "*-*/3-01", "*-01-01", "*-*-31"}),
		}
		if h.chance(0.5) {
			samples := pickOf(h, []int64{100, 500, 2000})
			inp.Samples = &samples
		}
		h.keep("forecast settings", h.s.SetForecastSettings(ctx, inp))
	}
	if h.chance(0.8) {
		first := h.between(2023, 2026)
		for year := first; year <= first+h.between(0, 3); year++ {
			i := year - 2023
			_, err := h.s.UpsertSweYearlyParams(ctx, SweYearlyParams{
				Amount:        []float64{74300, 76200, 80600, 83400, 86100, 88700, 91200}[i],
				Prisbasbelopp: []float64{52500, 57300, 58800, 59200, 60400, 61700, 62900}[i],
				SchablonRanta: []float64{0.0194, 0.0362, 0.0296, 0.0355, 0.031, 0.0275, 0.03}[i],
				IskFribelopp:  []float64{0, 0, 150000, 300000, 300000, 300000, 300000}[i],
				ValidFrom:     genDate(year, 1, 1),
			})
			h.keep("yearly params", err)
		}
	}

	// What the other entries point to.
	for i := 0; i < h.count(0, 3, 3, 5); i++ {
		name := []string{"Likvida medel", "Sparande", "Investeringar", "Lån", "Pension"}[i]
		at, err := h.s.UpsertAccountType(ctx, AccountTypeInput{Name: name, Color: pickOf(h, genColors)})
		h.keep("account type", err)
		h.types = append(h.types, at.ID)
	}
	for i := 0; i < h.count(0, 4, 4, 8); i++ {
		inp := TransferTemplateCategoryInput{Name: genCategories[i]}
		if color := pickOf(h, genColors); color != "" {
			inp.Color = &color
		}
		c, err := h.s.UpsertCategory(ctx, inp)
		h.keep("category", err)
		h.categories = append(h.categories, c.ID)
	}
	events := 0
	if h.large || h.chance(0.55) {
		events = h.count(1, 3, 2, 5)
	}
	for i := 0; i < events; i++ {
		planned := h.chance(0.65)
		ev, err := h.s.UpsertEvent(ctx, EventInput{Name: genEventNames[i], Date: h.day(-200, 900), Planned: &planned})
		h.keep("event", err)
		h.events = append(h.events, ev)
	}
	for i := 0; i < h.between(0, 2); i++ {
		_, err := h.s.UpsertSpecialDate(ctx, SpecialDateInput{Name: fmt.Sprintf("Dag %d", i+1), Date: h.day(-100, 900), Color: pickOf(h, genColors)})
		h.keep("special date", err)
	}

	h.buildAccounts()
	for i := 0; i < h.count(0, 6, 14, 30); i++ {
		h.buildTransferTemplate(i)
	}
	for i := 0; i < h.count(0, 2, 2, 4); i++ {
		h.buildSalary(i)
	}
	h.buildPaydayTransfers()
	for i := 0; i < h.count(0, 2, 2, 3); i++ {
		h.buildBillAccount(i)
	}
	startups := 0
	if h.large {
		startups = h.between(1, 2)
	} else if h.chance(0.2) {
		startups = 1
	}
	for i := 0; i < startups; i++ {
		h.buildStartupShares(i)
	}
	if h.uncertain && !h.madeUnsure {
		_, err := h.s.UpsertTransferTemplate(ctx, TransferTemplate{
			Name: "Osäker utgift", FromAccountID: h.account(), AmountType: TransferAmountFixed,
			AmountFixed: uncertain.NewUniform(500, 1500), Recurrence: "*-*-10", StartDate: h.day(-100, 0), Enabled: true,
		})
		h.keep("uncertain transfer template", err)
	}
}

func genDate(year, month, day int) date.Date {
	d, err := date.ParseDate(fmt.Sprintf("%04d-%02d-%02d", year, month, day))
	if err != nil {
		panic(err)
	}
	return d
}

func (h *household) buildAccounts() {
	ctx := h.ctx
	h.loans = map[string]bool{}
	names := h.r.Perm(len(genAccountNames))
	n := h.count(1, 5, 9, 16)
	for i := 0; i < n; i++ {
		name := genAccountNames[names[i]]
		inp := AccountInput{Name: name, IsISK: !genLoanNames[name] && h.chance(0.2)}
		if len(h.types) > 0 && h.chance(0.8) {
			inp.TypeID = pickOf(h, h.types)
		}
		if !genLoanNames[name] && h.chance(0.2) {
			limit := h.money(10000, 400000)
			inp.BalanceUpperLimit = &limit
		}
		if h.chance(0.15) {
			inp.BudgetCategoryID = h.category()
		}
		if len(h.events) > 0 && h.chance(0.12) {
			inp.EventID = pickOf(h, h.events).ID
		}
		acc, err := h.s.UpsertAccount(ctx, inp)
		h.keep("account", err)
		h.accounts = append(h.accounts, acc.ID)
		h.loans[acc.ID] = genLoanNames[name]

		// Snapshots, on different days for each account. Some are older than any Forecast Start.
		snapshots := 0
		switch r := h.r.Float64(); {
		case r < 0.1:
		case r < 0.45:
			snapshots = 1
		default:
			snapshots = h.between(2, 4)
		}
		balance := h.money(0, 900000)
		if genLoanNames[name] {
			balance = -h.money(1000, 3000000)
		}
		day := h.day(-900, -1)
		for j := 0; j < snapshots; j++ {
			if j == snapshots-1 {
				switch h.r.IntN(6) {
				case 0:
					day = h.today
				case 1:
					day = h.day(1, 40)
				}
			}
			if h.chance(0.05) {
				balance = 0
			}
			_, err := h.s.UpsertAccountSnapshot(ctx, acc.ID, AccountSnapshotInput{Date: day, Balance: h.value(balance)})
			h.keep("snapshot", err)
			day = day.Add(date.Duration(h.between(1, 300)) * date.Day)
			if day > h.today {
				day = h.day(-20, 0)
			}
			balance = math.Round(balance*(0.8+h.r.Float64()*0.5)*100) / 100
		}

		// Growth models, one after the other and sometimes overlapping.
		models := h.between(0, 3)
		if h.chance(0.3) {
			models = 0
		}
		for j := 0; j < models; j++ {
			rate := pickOf(h, []float64{0, 0.01, 0.025, 0.035, 0.05, 0.07, 0.085, 0.12, -0.02})
			gm := AccountGrowthModelInput{AccountID: acc.ID, Type: GrowthModelFixed, AnnualRate: h.value(rate), AnnualVolatility: uncertain.NewFixed(0)}
			if h.chance(0.25) {
				gm.Type = GrowthModelLogNormal
				if h.uncertain && h.chance(0.6) {
					gm.AnnualVolatility = uncertain.NewFixed(pickOf(h, []float64{0.05, 0.15, 0.25}))
					h.madeUnsure = true
				}
			}
			d := h.dated(0.15, -1500, 400)
			gm.EventID, gm.StartDate, gm.StartOffset, gm.OffsetEventID = d.eventID, d.day, d.offset, d.offsetEventID
			if h.chance(0.35) {
				end, endOffset := h.later(d, 30, 1500)
				if endOffset == nil {
					gm.EndDate = &end
				}
				gm.EndOffset = endOffset
			}
			_, err := h.s.UpsertAccountGrowthModel(ctx, gm)
			h.keep("growth model", err)
		}
	}
	// Interest and other cash flows paid out to another account.
	for _, id := range h.accounts {
		if !h.chance(0.25) {
			continue
		}
		acc, err := h.s.GetAccount(ctx, id)
		h.keep("get account", err)
		inp := AccountInput{
			ID: acc.ID, Name: acc.Name, BalanceUpperLimit: acc.BalanceUpperLimit, TypeID: acc.TypeID,
			BudgetCategoryID: acc.BudgetCategoryID, IsISK: acc.IsISK, EventID: acc.EventID,
			CashFlowFrequency: string(pickOf(h, []date.Cron{"*-*-01", "*-12-31", "*-*/3-28", "*-*-31", "*-*-*"})),
		}
		if to := h.account(); to != id && h.chance(0.85) {
			inp.CashFlowDestinationID = to
		}
		_, err = h.s.UpsertAccount(ctx, inp)
		h.keep("account cash flow", err)
	}
}

func (h *household) buildTransferTemplate(i int) {
	ctx := h.ctx
	tt := TransferTemplate{
		Name:             fmt.Sprintf("%s %d", pickOf(h, genTransfers), i+1),
		AmountType:       TransferAmountFixed,
		AmountFixed:      uncertain.NewFixed(0),
		Priority:         int64(h.between(0, 5)),
		Recurrence:       pickOf(h, genRecurrences),
		Enabled:          h.chance(0.9),
		BudgetCategoryID: h.category(),
	}
	switch r := h.r.Float64(); {
	case r < 0.15:
		tt.ToAccountID = h.account() // income from outside
	case r < 0.35:
		tt.FromAccountID = h.account() // an expense
	default:
		tt.FromAccountID, tt.ToAccountID = h.account(), h.account()
		if tt.FromAccountID == tt.ToAccountID && h.chance(0.9) {
			tt.ToAccountID = ""
		}
	}
	if h.chance(0.25) {
		tt.AmountType = TransferAmountPercent
		tt.AmountPercent = pickOf(h, []float64{0.05, 0.1, 0.25, 1.0 / 3, 0.5, 1})
	} else {
		amount := h.money(100, 30000)
		switch h.r.IntN(30) {
		case 0:
			amount = -amount
		case 1:
			amount = 0
		}
		tt.AmountFixed = h.value(amount)
	}
	if h.chance(0.12) {
		tt.Recurrence = "" // a one-off on its Start Date
	}
	d := h.dated(0.2, -900, 500)
	tt.EventID, tt.StartDate, tt.StartOffset, tt.OffsetEventID = d.eventID, d.day, d.offset, d.offsetEventID
	if d.offset == nil && h.chance(0.2) {
		end, _ := h.later(d, 1, 900)
		tt.EndDate = &end
	}
	saved, err := h.s.UpsertTransferTemplate(ctx, tt)
	h.keep("transfer template", err)
	if err != nil || !h.chance(0.22) {
		return
	}
	for j := 0; j < h.between(1, 2); j++ {
		d := h.dated(0.5, -100, 900)
		_, err := h.s.UpsertTransferTemplateEnd(ctx, TransferTemplateEnd{
			TransferTemplateID: saved.ID, Date: d.day, EventID: d.eventID, DateOffset: d.offset, OffsetEventID: d.offsetEventID,
		})
		h.keep("transfer template end", err)
	}
}

// buildPaydayTransfers moves money on between accounts on the day a Salary is paid, which is what the
// Transfer Calculator works out: it only has transfers on a day with an amount to enter.
func (h *household) buildPaydayTransfers() {
	if len(h.paydays) == 0 || len(h.accounts) < 2 || !h.chance(0.7) {
		return
	}
	for i := 0; i < h.between(1, 4); i++ {
		sal := pickOf(h, h.paydays)
		tt := TransferTemplate{
			Name:             fmt.Sprintf("Löningsdag %d", i+1),
			FromAccountID:    sal.ToAccountID,
			ToAccountID:      h.account(),
			AmountType:       TransferAmountFixed,
			AmountFixed:      uncertain.NewFixed(h.money(500, 12000)),
			Priority:         int64(h.between(0, 5)),
			Recurrence:       sal.Recurrence,
			StartDate:        h.day(-400, 0),
			Enabled:          true,
			BudgetCategoryID: h.category(),
		}
		if tt.FromAccountID == "" || h.chance(0.3) {
			tt.FromAccountID = h.account()
		}
		if h.chance(0.3) {
			tt.AmountType, tt.AmountFixed = TransferAmountPercent, uncertain.NewFixed(0)
			tt.AmountPercent = pickOf(h, []float64{0.1, 0.25, 0.5, 1})
		}
		_, err := h.s.UpsertTransferTemplate(h.ctx, tt)
		h.keep("payday transfer template", err)
	}
}

func (h *household) buildSalary(i int) {
	ctx := h.ctx
	sal := Salary{
		Name:             genSalaryNames[i],
		ToAccountID:      h.account(),
		Priority:         int64(h.between(0, 3)),
		Recurrence:       pickOf(h, []date.Cron{"*-*-25", "*-*-25", "*-*-25", "*-*-27", "*-*-31", "*-*-01"}),
		BudgetCategoryID: h.category(),
		Enabled:          h.chance(0.9),
		IsGross:          h.chance(0.55),
	}
	if h.chance(0.05) {
		sal.ToAccountID = ""
	}
	if h.chance(0.45) {
		sal.PensionAccountID = h.account()
	}
	// The only Tax Table there is is number 31 of 2025, which today's year must be 2025 or 2026 to use.
	// So most gross Salaries are taxed by it, and a few by a table or in a year there is none for, which
	// fails.
	if year := h.today.Year(); year != 2025 && year != 2026 && sal.IsGross {
		sal.IsGross = h.chance(0.15)
	}
	if sal.IsGross {
		taxed := []struct {
			rate         int
			churchMember bool
		}{{0, false}, {0, true}, {1, false}, {2, true}}
		if h.chance(0.08) {
			taxed = taxed[:0:0]
			taxed = append(taxed, struct {
				rate         int
				churchMember bool
			}{1, true}, struct {
				rate         int
				churchMember bool
			}{2, false}, struct {
				rate         int
				churchMember bool
			}{3, h.chance(0.5)})
		}
		by := pickOf(h, taxed)
		sal.Kommun, sal.Forsamling, sal.ChurchMember = genTaxRates[by.rate].kommun, genTaxRates[by.rate].forsamling, by.churchMember
	}
	if len(h.events) > 0 && h.chance(0.1) {
		sal.EventID = pickOf(h, h.events).ID
	}
	saved, err := h.s.UpsertSalary(ctx, sal)
	h.keep("salary", err)
	if err != nil {
		return
	}
	h.paydays = append(h.paydays, saved)
	// A gross Salary is taxed by the Tax Table of the year each part of it starts in, and there is only
	// one for 2025. So most gross Salaries start in 2025 or later, and a few earlier, which fails.
	earliest := -900
	if sal.IsGross && h.chance(0.95) {
		earliest = max(earliest, int(genDate(2025, 1, 1)-h.today))
	}
	start := h.day(min(earliest, -30), max(earliest, -30))
	amounts := h.between(1, 4)
	if h.chance(0.04) {
		amounts = 0
	}
	amount := h.money(18000, 60000)
	if sal.IsGross {
		amount = h.money(24000, 110000)
	}
	for j := 0; j < amounts; j++ {
		inp := SalaryAmount{SalaryID: saved.ID, Amount: h.value(amount), StartDate: start}
		if j > 0 && len(h.events) > 0 && h.chance(0.25) {
			d := h.dated(1, 0, 0)
			inp.EventID, inp.StartDate, inp.StartOffset, inp.OffsetEventID = d.eventID, d.day, d.offset, d.offsetEventID
			if d.offset != nil && *d.offset < 0 {
				inp.StartOffset = genDays(int64(-*d.offset / date.Day))
			}
		}
		_, err := h.s.UpsertSalaryAmount(ctx, inp)
		h.keep("salary amount", err)
		start = start.Add(date.Duration(h.between(60, 500)) * date.Day)
		amount = math.Round(amount*(1+h.r.Float64()*0.08)/100) * 100
	}
	from := func(inEvent float64) dating {
		lo := max(earliest, -400)
		return h.dated(inEvent, lo, max(lo, 0)+700)
	}
	for j := 0; j < h.between(0, 2); j++ {
		d := from(0.15)
		if d.offset != nil && *d.offset < 0 {
			d.offset = genDays(0)
		}
		_, err := h.s.UpsertSalaryAdjustment(ctx, SalaryAdjustment{
			SalaryID: saved.ID, ValidFrom: d.day, EventID: d.eventID, ValidFromOffset: d.offset, OffsetEventID: d.offsetEventID,
			VacationDaysPerYear:  float64(pickOf(h, []int{0, 25, 25, 30, 32})),
			SickDaysPerOccasion:  float64(h.between(0, 3)),
			SickOccasionsPerYear: float64(h.between(0, 4)),
			VABDaysPerYear:       float64(pickOf(h, []int{0, 0, 5, 12, 20})),
		})
		h.keep("salary adjustment", err)
	}
	for j := 0; j < h.between(0, 2); j++ {
		if !h.chance(0.6) {
			continue
		}
		d := from(0.3)
		if d.offset != nil && *d.offset < 0 {
			d.offset = genDays(0)
		}
		end, endOffset := h.later(d, 30, 400)
		_, err := h.s.UpsertPartialParentalLeave(ctx, PartialParentalLeave{
			SalaryID: saved.ID, StartDate: d.day, EndDate: end, EventID: d.eventID, StartOffset: d.offset, EndOffset: endOffset, OffsetEventID: d.offsetEventID,
			SjukDaysPerYear:        float64(pickOf(h, []int{0, 20, 40, 60, 104})),
			LagstaDaysPerYear:      float64(pickOf(h, []int{0, 0, 10, 30})),
			SkippedWorkDaysPerYear: float64(pickOf(h, []int{0, 20, 52, 104})),
		})
		h.keep("partial parental leave", err)
	}
	for j := 0; j < h.between(0, 2); j++ {
		if !h.chance(0.6) {
			continue
		}
		d := from(0.3)
		if d.offset != nil && *d.offset < 0 {
			d.offset = genDays(0)
		}
		end, endOffset := h.later(d, 30, 400)
		_, err := h.s.UpsertFullParentalLeave(ctx, FullParentalLeave{
			SalaryID: saved.ID, StartDate: d.day, EndDate: end, EventID: d.eventID, StartOffset: d.offset, EndOffset: endOffset, OffsetEventID: d.offsetEventID,
			SjukDaysPerWeek: pickOf(h, []float64{7, 7, 5, 4, 3.5, 0}),
		})
		h.keep("full parental leave", err)
	}
	if h.chance(0.2) {
		d := h.dated(0.5, 30, 900)
		_, err := h.s.UpsertSalaryEnd(ctx, SalaryEnd{SalaryID: saved.ID, Date: d.day, EventID: d.eventID, DateOffset: d.offset, OffsetEventID: d.offsetEventID})
		h.keep("salary end", err)
	}
}

func (h *household) buildBillAccount(i int) {
	ctx := h.ctx
	ba, err := h.s.UpsertBillAccount(ctx, BillAccount{
		Name:          []string{"Räkningar", "Abonnemang", "Bilen"}[i],
		FromAccountID: h.account(),
		Recurrence:    pickOf(h, []date.Cron{"*-*-28", "*-*-28", "*-*-01", "*-*/3-15", "*-*-31"}),
		Priority:      int64(h.between(0, 3)),
		Enabled:       h.chance(0.9),
	})
	h.keep("bill account", err)
	if err != nil {
		return
	}
	names := h.r.Perm(len(genBillNames))
	for j := 0; j < h.count(1, 4, 3, 7); j++ {
		in := Bill{BillAccountID: ba.ID, Name: genBillNames[names[j]], BudgetCategoryID: h.category(), Enabled: h.chance(0.9)}
		if len(h.events) > 0 && h.chance(0.12) {
			in.EventID = pickOf(h, h.events).ID
		}
		bill, err := h.s.UpsertBill(ctx, in)
		h.keep("bill", err)
		if err != nil {
			continue
		}
		start := h.dated(0, -800, 100)
		amounts := h.between(1, 3)
		if h.chance(0.04) {
			amounts = 0
		}
		for k := 0; k < amounts; k++ {
			amount := BillAmount{BillID: bill.ID, Period: BillPeriodMonthly, StartDate: start.day}
			value := h.money(49, 9000)
			if h.chance(0.3) {
				amount.Period = BillPeriodYearly
				value = h.money(300, 30000)
			}
			if h.chance(0.08) {
				amount.Period = "" // saved as monthly
			}
			amount.Amount = h.value(value)
			if h.chance(0.4) {
				amount.Currency = pickOf(h, genCurrencies)
			}
			if k > 0 && len(h.events) > 0 && h.chance(0.2) {
				d := h.dated(1, 0, 0)
				amount.EventID, amount.StartDate, amount.StartOffset, amount.OffsetEventID = d.eventID, d.day, d.offset, d.offsetEventID
			} else if h.chance(0.25) {
				end, _ := h.later(start, 20, 700)
				amount.EndDate = &end
			}
			_, err := h.s.UpsertBillAmount(ctx, amount)
			h.keep("bill amount", err)
			start.day = start.day.Add(date.Duration(h.between(30, 500)) * date.Day)
		}
		if h.chance(0.2) {
			d := h.dated(0.5, -50, 900)
			_, err := h.s.UpsertBillEnd(ctx, BillEnd{BillID: bill.ID, Date: d.day, EventID: d.eventID, DateOffset: d.offset, OffsetEventID: d.offsetEventID})
			h.keep("bill end", err)
		}
	}
}

func (h *household) buildStartupShares(i int) {
	ctx := h.ctx
	inp := AccountInput{Name: []string{"Aktier i Exempelbolaget", "Aktier i Provbolaget"}[i]}
	if len(h.types) > 0 && h.chance(0.8) {
		inp.TypeID = pickOf(h, h.types)
	}
	shares := &StartupShareAccountInput{}
	if h.chance(0.7) {
		taxRate, discount := pickOf(h, []float64{0, 0.25, 0.3}), pickOf(h, []float64{1, 0.8, 0.5})
		shares.TaxRate, shares.ValuationDiscountFactor = &taxRate, &discount
	}
	acc, err := h.s.UpsertAccountWithStartupShares(ctx, inp, shares)
	h.keep("startup share account", err)
	if err != nil {
		return
	}
	// Investment rounds, sometimes two on one day.
	total := float64(h.between(10, 5000)) * 1000
	day := h.dated(0, -1600, -200)
	for j := 0; j < h.between(1, 5); j++ {
		round := InvestmentRoundInput{
			AccountID: acc.ID, Date: day.day, PreMoneyShares: total,
			Valuation:  h.money(1e6, 4e8),
			Investment: pickOf(h, []float64{0, 250000, 1e6, 5e6, 2.5e7}),
		}
		if j > 1 && len(h.events) > 0 && h.chance(0.3) {
			d := h.dated(1, 0, 0)
			round.EventID, round.Date, round.DateOffset, round.OffsetEventID = d.eventID, d.day, d.offset, d.offsetEventID
		}
		_, err := h.s.UpsertInvestmentRound(ctx, round)
		h.keep("investment round", err)
		total = math.Round(total * (1 + h.r.Float64()*0.3))
		if !h.chance(0.2) {
			day.day = day.day.Add(date.Duration(h.between(60, 600)) * date.Day)
		}
	}
	// Share changes, before and after the Forecast Start, each on its own day.
	owned := 0.0
	changeDay := h.day(-1500, -400)
	for j := 0; j < h.between(1, 4); j++ {
		change := ShareChangeInput{AccountID: acc.ID, Date: changeDay, DeltaShares: float64(h.between(1, 50) * 100)}
		change.TotalPrice = math.Round(change.DeltaShares * h.money(1, 400))
		if owned > 0 && h.chance(0.3) {
			change.DeltaShares = -math.Round(owned * pickOf(h, []float64{0.25, 0.5, 1}))
		}
		if h.chance(0.5) {
			change.CashAccountID = h.account()
		}
		if h.chance(0.1) {
			change.TotalPrice = 0
		}
		if j > 0 && len(h.events) > 0 && h.chance(0.25) {
			change.EventID, change.Date, change.DateOffset = pickOf(h, h.events).ID, 0, genDays(int64(h.between(0, 300)*7+j))
		}
		_, err := h.s.UpsertShareChange(ctx, change)
		h.keep("share change", err)
		owned += change.DeltaShares
		changeDay = changeDay.Add(date.Duration(h.between(100, 700)) * date.Day)
	}
	for j := 0; j < h.between(0, 2); j++ {
		grant := h.day(-900, 200)
		_, err := h.s.UpsertStartupShareOption(ctx, StartupShareOptionInput{
			AccountID: acc.ID, SourceAccountID: h.account(),
			Shares: float64(h.between(1, 90) * 100), StrikePricePerShare: h.money(1, 200),
			GrantDate: grant, EndDate: grant.Add(date.Duration(h.between(200, 2500)) * date.Day),
		})
		h.keep("startup share option", err)
	}
	if h.chance(0.12) {
		_, err := h.s.UpsertAccountSnapshot(ctx, acc.ID, AccountSnapshotInput{Date: h.day(-300, 0), Balance: uncertain.NewFixed(h.money(10000, 900000))})
		h.keep("startup share snapshot", err)
	}
}
