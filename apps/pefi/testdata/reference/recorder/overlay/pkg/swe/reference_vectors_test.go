package swe

// This file is part of the pefi reference recorder, not of pefigo. It writes the vectors of the Swedish
// rules: Tax Tables, salary adjustments, parental leave, ITP1 pension and the tax on an ISK.

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"testing"

	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/refvec"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

type refMemoryCache map[string]string

func (c refMemoryCache) Get(_ context.Context, key string) (string, bool, error) {
	v, ok := c[key]
	return v, ok, nil
}

func (c refMemoryCache) Set(_ context.Context, key, value string) error {
	c[key] = value
	return nil
}

// refTable31 are the real rows of Tax Table 31 for 2025, from pefigo's own test data.
func refTable31(t *testing.T) []TaxTableRow {
	raw, err := os.ReadFile(filepath.Join("testdata", "tax_table_31_2025.json"))
	if err != nil {
		t.Fatal(err)
	}
	var results []map[string]string
	if err := json.Unmarshal(raw, &results); err != nil {
		t.Fatal(err)
	}
	rows, err := TaxTableRowsFromSkatteverket(results)
	if err != nil {
		t.Fatal(err)
	}
	return rows
}

func refRow(row TaxTableRow) []refvec.Num {
	percent := 0.0
	if row.Percent {
		percent = 1
	}
	return refvec.Nums(row.From, row.To, percent, row.Tax)
}

func TestReferenceVectorsTaxTables(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	ctx := context.Background()
	table31 := refTable31(t)
	lookupOf := func(rows []TaxTableRow) (func(float64) float64, error) {
		data := MemoryTaxData{Tables: map[TaxTableKey][]TaxTableRow{{Number: 31, Year: "2025"}: rows}}
		return NewClient(refMemoryCache{}, WithTaxData(data)).NewTaxLookup(ctx, 31, "2025")
	}

	// Every income where Tax Table 31 changes, and around it.
	lookup, err := lookupOf(table31)
	if err != nil {
		t.Fatal(err)
	}
	incomes := map[float64]bool{}
	for _, f := range []float64{-1000, -1, 0, 0.5, 1, 1999, 2000.5, 25000, 31250, 31250.5, 45000, 79999.99, 80000, 80000.5, 80001, 123456.78, 250000, 1e6, 1e7, 1e9} {
		incomes[f] = true
	}
	for _, row := range table31 {
		for _, f := range []float64{row.From - 1, row.From - 0.5, row.From, row.To, row.To + 0.5} {
			if f > 0 {
				incomes[f] = true
			}
		}
	}
	var sorted []float64
	for f := range incomes {
		sorted = append(sorted, f)
	}
	sort.Float64s(sorted)
	var table31Vectors [][]refvec.Num
	for _, f := range sorted {
		table31Vectors = append(table31Vectors, refvec.Nums(f, lookup(f)))
	}

	type smallVector struct {
		Rows    [][]refvec.Num `json:"rows"`
		Incomes []refvec.Num   `json:"incomes,omitempty"`
		Taxes   []refvec.Num   `json:"taxes,omitempty"`
		Error   string         `json:"error,omitempty"`
	}
	var small []smallVector
	for _, rows := range [][]TaxTableRow{
		{{From: 1, To: 1000, Tax: 0}, {From: 1001, To: 2000, Tax: 150}, {From: 2001, To: 0, Percent: true, Tax: 30}},
		{{From: 2001, To: 0, Percent: true, Tax: 30}, {From: 1001, To: 2000, Tax: 150}, {From: 1, To: 1000, Tax: 0}},
		{{From: 1001, To: 2000, Tax: 150}, {From: 2001, To: 0, Tax: 700}},
		{{From: 1, To: 1000, Tax: 100}, {From: 1500, To: 2000, Tax: 300}, {From: 2001, To: 3000, Percent: true, Tax: 25}, {From: 3001, To: 0, Percent: true, Tax: 33.5}},
		{{From: 0, To: 0, Percent: true, Tax: 20}},
		{{From: 1, To: 1000, Tax: 100}, {From: 1001, To: 2000, Tax: 150}},
		{},
	} {
		v := smallVector{Rows: [][]refvec.Num{}}
		for _, row := range rows {
			v.Rows = append(v.Rows, refRow(row))
		}
		lookup, err := lookupOf(rows)
		if err != nil {
			v.Error = err.Error()
		} else {
			for _, f := range []float64{-5, 0, 0.5, 1, 500, 1000, 1000.5, 1001, 1250, 1499, 1500, 2000, 2000.5, 2001, 2500, 3000, 3000.5, 3001, 10000} {
				v.Incomes, v.Taxes = append(v.Incomes, refvec.Num(f)), append(v.Taxes, refvec.Num(lookup(f)))
			}
		}
		small = append(small, v)
	}

	type rowVector struct {
		Row    map[string]string `json:"row"`
		Parsed []refvec.Num      `json:"parsed,omitempty"`
		Error  string            `json:"error,omitempty"`
	}
	var parsed []rowVector
	for _, row := range []map[string]string{
		{"tabellnr": "31", "år": "2025", "antal dgr": "30B", "inkomst fr.o.m.": "79801", "inkomst t.o.m.": "80000", "kolumn 1": "25985", "kolumn 2": "25784"},
		{"tabellnr": "31", "år": "2025", "antal dgr": "30%", "inkomst fr.o.m.": "80001", "inkomst t.o.m.": "80400", "kolumn 1": "33"},
		{"antal dgr": "30%", "inkomst fr.o.m.": "1560801", "inkomst t.o.m.": "", "kolumn 1": "52"},
		{"antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "2000", "kolumn 1": "0"},
		{"antal dgr": "14", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "2000", "kolumn 1": "12.5"},
		{"antal dgr": "30B", "inkomst fr.o.m.": "", "inkomst t.o.m.": "2000", "kolumn 1": "0"},
		{"antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "x", "kolumn 1": "0"},
		{"antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "2000", "kolumn 1": ""},
		{"antal dgr": "30B", "inkomst fr.o.m.": "1 000", "inkomst t.o.m.": "2000", "kolumn 1": "5"},
		{},
	} {
		v := rowVector{Row: row}
		got, err := taxTableRowFromSkatteverket(row)
		if err != nil {
			v.Error = err.Error()
		} else {
			v.Parsed = refRow(got)
		}
		parsed = append(parsed, v)
	}

	type numberVector struct {
		Row          map[string]string `json:"row"`
		ChurchMember bool              `json:"church_member"`
		Number       *int              `json:"number,omitempty"`
		Error        string            `json:"error,omitempty"`
	}
	var answer []map[string]string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(RowStoreResponse{ResultCount: len(answer), Results: answer})
	}))
	defer server.Close()
	var numbers []numberVector
	for _, rates := range [][2]string{
		{"30.67", "31.44"}, {"30.923", "31.653"}, {"30.223", "31.003"}, {"32.093", "32.983"}, {"29.273", "30.013"}, {"34.693", "35.823"},
		{"31.5", "32.5"}, {"31.4999", "32.4999"}, {"30.5", "31.50001"}, {"32,25", "33,75"}, {"31", "32"}, {" 31.2", "32.2 "}, {"abc", ""}, {"", "31"},
	} {
		for _, churchMember := range []bool{false, true} {
			row := map[string]string{"kommun": "EXEMPELKOMMUN", "församling": "EXEMPELFÖRSAMLING", "år": "2025", "summa, exkl. kyrkoavgift": rates[0], "summa, inkl. kyrkoavgift": rates[1]}
			answer = []map[string]string{row}
			v := numberVector{Row: row, ChurchMember: churchMember}
			number, err := NewClient(refMemoryCache{}, WithTaxRateURL("http://rates.test"), WithHTTPClient(refClient(server))).GetTaxTableNumber(ctx, "EXEMPELKOMMUN", "EXEMPELFÖRSAMLING", "2025", churchMember)
			if err != nil {
				v.Error = err.Error()
			} else {
				v.Number = &number
			}
			numbers = append(numbers, v)
		}
	}
	for _, row := range []map[string]string{nil, {"kommun": "EXEMPELKOMMUN"}} {
		answer = nil
		if row != nil {
			answer = []map[string]string{row}
		}
		v := numberVector{Row: row}
		number, err := NewClient(refMemoryCache{}, WithTaxRateURL("http://rates.test"), WithHTTPClient(refClient(server))).GetTaxTableNumber(ctx, "EXEMPELKOMMUN", "EXEMPELFÖRSAMLING", "2025", false)
		if err != nil {
			v.Error = err.Error()
		} else {
			v.Number = &number
		}
		numbers = append(numbers, v)
	}

	err = refvec.Write("tax_tables", "Tax Tables (pkg/swe): the monthly tax on a monthly income, by column 1 of Skatteverket's table. A row is [from, to, percent, tax]: the tax on the incomes from from up to and including to, in kronor, or with percent 1 as a percentage of the whole income. to is 0 for the last row.",
		refvec.Section{Name: "lookup_table_31_2025", About: "The tax by the real Tax Table 31 of 2025, whose rows are in refdata/tax_table_31_2025.json, as [income, tax]: every income where the table changes and around it.", Vectors: table31Vectors},
		refvec.Section{Name: "lookup", About: "The tax by a made-up table at each of incomes, or the error of a table that can't be used. The rows are used sorted by from, and an income between two rows has the tax of the row before it.", Vectors: small},
		refvec.Section{Name: "skatteverket_row", About: "A row as Skatteverket's open data gives it, and the row it is read as, or the error.", Vectors: parsed},
		refvec.Section{Name: "table_number", About: "The number of the Tax Table of a kommun and församling: the tax rate of the row Skatteverket answers with, with or without the church fee, rounded half away from zero to a whole number. row null stands for no rows.", Vectors: numbers},
	)
	if err != nil {
		t.Fatal(err)
	}
}

// refClient is an HTTP client that sends every request to server, whatever its address.
func refClient(server *httptest.Server) *http.Client {
	return &http.Client{Transport: refTransport{server}}
}

type refTransport struct{ server *httptest.Server }

func (t refTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	to := r.Clone(r.Context())
	to.URL.Scheme, to.URL.Host = "http", t.server.Listener.Addr().String()
	return http.DefaultTransport.RoundTrip(to)
}

func TestReferenceVectorsSalary(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	r := rand.New(rand.NewPCG(13, 21))
	grosses := []float64{0, 1234.56, 15000, 25000, 31250, 38000, 40000, 45000, 47750, 49000, 49000.01, 49333.33, 52000, 60000, 80000, 80001, 100000, 150000}
	prisbasbelopp := []float64{57300, 58800, 59200, 52500, 0}
	pick := func(of []float64) float64 { return of[r.IntN(len(of))] }

	var vacation, sick, vab, partial, full, pension [][]refvec.Num
	for _, c := range [][]float64{{40000, 25}, {40000, 30}, {50000, 25}, {0, 25}, {40000, 0}, {31250, 32}, {45000, 27.5}} { // some from pefigo's own tests
		vacation = append(vacation, refvec.Nums(c[0], c[1], CalculateVacationPaySupplement(c[0], c[1])))
	}
	for i := 0; i < 40; i++ {
		gross, days := pick(grosses), float64(r.IntN(41))
		vacation = append(vacation, refvec.Nums(gross, days, CalculateVacationPaySupplement(gross, days)))
	}
	for _, c := range [][]float64{{40000, 3, 2, 58800}, {40000, 1, 4, 58800}, {60000, 5, 2, 58800}, {40000, 0, 2, 58800}, {40000, 3, 0, 58800}, {40000, 0.5, 2, 58800}, {55000, 14, 1, 58800}} {
		sick = append(sick, refvec.Nums(c[0], c[1], c[2], c[3], CalculateSickPayDeduction(c[0], c[1], c[2], c[3])))
	}
	for i := 0; i < 50; i++ {
		c := []float64{pick(grosses), float64(r.IntN(8)), float64(r.IntN(6)), pick(prisbasbelopp)}
		sick = append(sick, refvec.Nums(c[0], c[1], c[2], c[3], CalculateSickPayDeduction(c[0], c[1], c[2], c[3])))
	}
	for _, c := range [][]float64{{40000, 10, 58800}, {60000, 10, 58800}, {40000, 0, 58800}, {30000, 5, 57300}} {
		vab = append(vab, refvec.Nums(c[0], c[1], c[2], CalculateVABDeduction(c[0], c[1], c[2])))
	}
	for i := 0; i < 50; i++ {
		c := []float64{pick(grosses), float64(r.IntN(30)), pick(prisbasbelopp)}
		vab = append(vab, refvec.Nums(c[0], c[1], c[2], CalculateVABDeduction(c[0], c[1], c[2])))
	}
	for _, c := range [][]float64{{40000, 40, 0, 52, 58800}, {40000, 0, 0, 0, 58800}, {60000, 104, 0, 104, 58800}, {40000, 0, 30, 30, 58800}, {40000, 60, 0, 0, 58800}, {40000, 0, 0, 52, 58800}} {
		partial = append(partial, refvec.Nums(c[0], c[1], c[2], c[3], c[4], CalculatePartialParentalLeaveDeduction(c[0], c[1], c[2], c[3], c[4])))
	}
	for i := 0; i < 60; i++ {
		c := []float64{pick(grosses), pick([]float64{0, 20, 40, 60, 104}), pick([]float64{0, 0, 10, 30}), pick([]float64{0, 20, 52, 104}), pick(prisbasbelopp)}
		partial = append(partial, refvec.Nums(c[0], c[1], c[2], c[3], c[4], CalculatePartialParentalLeaveDeduction(c[0], c[1], c[2], c[3], c[4])))
	}
	type breakdownVector struct {
		Gross         refvec.Num `json:"gross"`
		DaysPerWeek   refvec.Num `json:"sjuk_days_per_week"`
		Prisbasbelopp refvec.Num `json:"prisbasbelopp"`
		Breakdown     refBD      `json:"breakdown"`
	}
	var fullBreakdowns []breakdownVector
	for _, gross := range grosses {
		for _, days := range []float64{7, 5, 4, 3.5, 0} {
			pbb := pick(prisbasbelopp)
			full = append(full, refvec.Nums(gross, days, pbb, CalculateFullParentalLeaveCompensation(gross, days, pbb)))
			if days == 7 || days == 3.5 {
				fullBreakdowns = append(fullBreakdowns, breakdownVector{refvec.Num(gross), refvec.Num(days), refvec.Num(pbb), refBreakdown(CalculateFullParentalLeaveBreakdown(gross, days, pbb))})
			}
		}
	}
	for _, gross := range append(grosses, 46437.5, 46437.51, 47625, 50375, 50375.01, 52125, 53687.5, 200000) {
		for _, ibb := range []float64{74300, 76200, 80600, 83400, 0} {
			pension = append(pension, refvec.Nums(gross, ibb, CalculateITP1Pension(gross, ibb)))
		}
	}

	// The whole breakdown of a gross salary, taxed by the real Tax Table 31 of 2025.
	lookup, err := NewClient(refMemoryCache{}, WithTaxData(MemoryTaxData{Tables: map[TaxTableKey][]TaxTableRow{{Number: 31, Year: "2025"}: refTable31(t)}})).NewTaxLookup(context.Background(), 31, "2025")
	if err != nil {
		t.Fatal(err)
	}
	type salaryVector struct {
		Gross     refvec.Num   `json:"gross"`
		Params    []refvec.Num `json:"params"`
		Adjusted  refvec.Num   `json:"adjusted_gross"`
		Breakdown refBD        `json:"breakdown"`
	}
	var breakdowns []salaryVector
	add := func(gross float64, p SalaryAdjustmentParams) {
		bd := CalculateSalaryBreakdown(gross, p, lookup)
		breakdowns = append(breakdowns, salaryVector{
			Gross:     refvec.Num(gross),
			Params:    refvec.Nums(p.YearlyVacationDays, p.SickDaysPerOccasion, p.SickOccasionsPerYear, p.VABDaysPerYear, p.ParentalSjukDaysPerYear, p.ParentalLagstaDaysPerYear, p.ParentalSkippedWorkDaysPerYear, p.Prisbasbelopp),
			Adjusted:  refvec.Num(AdjustGrossSalary(gross, p)),
			Breakdown: refBreakdown(bd),
		})
	}
	for _, gross := range grosses {
		add(gross, SalaryAdjustmentParams{})
		add(gross, SalaryAdjustmentParams{YearlyVacationDays: 25, Prisbasbelopp: 58800})
		add(gross, SalaryAdjustmentParams{YearlyVacationDays: 30, SickDaysPerOccasion: 3, SickOccasionsPerYear: 2, VABDaysPerYear: 10, Prisbasbelopp: 58800})
	}
	for i := 0; i < 70; i++ {
		add(pick(grosses)+float64(r.IntN(900)), SalaryAdjustmentParams{
			YearlyVacationDays: pick([]float64{0, 25, 30, 32}), SickDaysPerOccasion: float64(r.IntN(4)), SickOccasionsPerYear: float64(r.IntN(5)),
			VABDaysPerYear: pick([]float64{0, 0, 5, 12, 20}), ParentalSjukDaysPerYear: pick([]float64{0, 0, 20, 40, 104}), ParentalLagstaDaysPerYear: pick([]float64{0, 0, 10, 30}),
			ParentalSkippedWorkDaysPerYear: pick([]float64{0, 0, 20, 52, 104}), Prisbasbelopp: pick(prisbasbelopp),
		})
	}

	if err := refvec.Write("salary_adjustments", "What changes a monthly gross salary before tax (pkg/swe): the vacation supplement, sick leave and VAB. A year has 260 working days.",
		refvec.Section{Name: "vacation_supplement", About: "CalculateVacationPaySupplement as [monthly gross, vacation days per year, supplement per month].", Vectors: vacation},
		refvec.Section{Name: "sick_pay_deduction", About: "CalculateSickPayDeduction as [monthly gross, sick days per occasion, occasions per year, prisbasbelopp, deduction per month].", Vectors: sick},
		refvec.Section{Name: "vab_deduction", About: "CalculateVABDeduction as [monthly gross, VAB days per year, prisbasbelopp, deduction per month].", Vectors: vab},
	); err != nil {
		t.Fatal(err)
	}
	if err := refvec.Write("parental_leave", "Parental leave (pkg/swe). pefigo does not tax what Försäkringskassan pays for a full parental leave: it is the net pay as it is.",
		refvec.Section{Name: "partial_deduction", About: "CalculatePartialParentalLeaveDeduction as [monthly gross, sjukpenning days per year, lägstanivå days per year, skipped work days per year, prisbasbelopp, deduction per month]. It can be negative.", Vectors: partial},
		refvec.Section{Name: "full_compensation", About: "CalculateFullParentalLeaveCompensation as [monthly gross, sjukpenning days per week, prisbasbelopp, compensation per month].", Vectors: full},
		refvec.Section{Name: "full_breakdown", About: "CalculateFullParentalLeaveBreakdown: the breakdown of a month of full parental leave, with the fields of salary_breakdown.json.", Vectors: fullBreakdowns},
	); err != nil {
		t.Fatal(err)
	}
	if err := refvec.Write("itp1_pension", "The ITP1 pension an employer pays (pkg/swe): 4.5 % of the salary up to 7.5 inkomstbasbelopp a year, 30 % of what is above.",
		refvec.Section{Name: "itp1", About: "CalculateITP1Pension as [monthly gross, inkomstbasbelopp, pension per month].", Vectors: pension},
	); err != nil {
		t.Fatal(err)
	}
	if err := refvec.Write("salary_breakdown", "The breakdown of a monthly gross salary (pkg/swe), taxed by the real Tax Table 31 of 2025 in refdata/tax_table_31_2025.json.",
		refvec.Section{Name: "breakdown", About: "CalculateSalaryBreakdown. params are [vacation days per year, sick days per occasion, sick occasions per year, VAB days per year, parental sjukpenning days per year, parental lägstanivå days per year, parental skipped work days per year, prisbasbelopp]. adjusted_gross is AdjustGrossSalary, the same number as in the breakdown.", Vectors: breakdowns},
	); err != nil {
		t.Fatal(err)
	}
}

type refBD struct {
	GrossMonthly             refvec.Num `json:"gross_monthly"`
	VacationSupplement       refvec.Num `json:"vacation_supplement"`
	SickPayDeduction         refvec.Num `json:"sick_pay_deduction"`
	VABDeduction             refvec.Num `json:"vab_deduction"`
	PartialParentalDeduction refvec.Num `json:"partial_parental_deduction"`
	AdjustedGross            refvec.Num `json:"adjusted_gross"`
	Tax                      refvec.Num `json:"tax"`
	NetMonthly               refvec.Num `json:"net_monthly"`
	IsFullParentalLeave      bool       `json:"is_full_parental_leave"`
	FKSjukCompensation       refvec.Num `json:"fk_sjuk_compensation"`
}

func refBreakdown(bd SalaryBreakdown) refBD {
	return refBD{
		refvec.Num(bd.GrossMonthly), refvec.Num(bd.VacationSupplement), refvec.Num(bd.SickPayDeduction), refvec.Num(bd.VABDeduction),
		refvec.Num(bd.PartialParentalDeduction), refvec.Num(bd.AdjustedGross), refvec.Num(bd.Tax), refvec.Num(bd.NetMonthly), bd.IsFullParentalLeave, refvec.Num(bd.FKSjukCompensation),
	}
}

func TestReferenceVectorsISK(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type yearParams struct {
		From          date.Date  `json:"from"`
		SchablonRanta refvec.Num `json:"schablon_ranta"`
		Fribelopp     refvec.Num `json:"fribelopp"`
	}
	type scenario struct {
		Name   string       `json:"name"`
		Params []yearParams `json:"params"`
		Days   [][]any      `json:"days"`
	}
	day := func(s string) date.Date {
		d, err := date.ParseDate(s)
		if err != nil {
			t.Fatal(err)
		}
		return d
	}
	run := func(name string, params []yearParams, from, to string, step int, balance func(i int, d date.Date) float64, deposit func(d date.Date) float64) scenario {
		tax := &ISKTax{ParamsFunc: func(d date.Date) ISKParams {
			var p ISKParams
			for _, y := range params {
				if !d.Before(y.From) {
					p = ISKParams{SchablonRanta: float64(y.SchablonRanta), Fribelopp: float64(y.Fribelopp)}
				}
			}
			return p
		}}
		cfg := uncertain.NewConfig(0, 100)
		s := scenario{Name: name, Params: params}
		i := 0
		for d := day(from); d <= day(to); d++ {
			// Every step days, and always around New Year and at the ends of the quarters.
			newYear := (d.Month() == 12 && d.Day() >= 30) || (d.Month() == 1 && d.Day() <= 2)
			quarterEnd := d.Add(date.Day).Day() == 1 && d.Month()%3 == 0
			if int(d-day(from))%step != 0 && !newYear && !quarterEnd {
				continue
			}
			b, dep := balance(i, d), deposit(d)
			got := tax.Apply(cfg, d, uncertain.NewFixed(b), uncertain.NewFixed(dep))
			s.Days = append(s.Days, []any{d, refvec.Num(b), refvec.Num(dep), refvec.Num(got.Sample(cfg)), refvec.Num(got.Mean())})
			i++
		}
		return s
	}
	noDeposit := func(date.Date) float64 { return 0 }
	monthly := func(amount float64) func(date.Date) float64 {
		return func(d date.Date) float64 {
			if d.Day() == 25 || d.Day() == 31 {
				return amount
			}
			return 0
		}
	}
	rate := []yearParams{{From: day("2000-01-01"), SchablonRanta: 0.0125}}
	years := []yearParams{
		{From: day("2024-01-01"), SchablonRanta: 0.0362, Fribelopp: 0},
		{From: day("2025-01-01"), SchablonRanta: 0.0296, Fribelopp: 150000},
		{From: day("2026-01-01"), SchablonRanta: 0.0355, Fribelopp: 300000},
	}
	scenarios := []scenario{
		run("a steady balance, no deposits", rate, "2025-01-15", "2027-01-03", 17, func(int, date.Date) float64 { return 100000 }, noDeposit),
		run("a growing balance with deposits", rate, "2025-01-01", "2027-01-02", 11, func(i int, _ date.Date) float64 { return 100000 + 1234.5*float64(i) }, monthly(2500)),
		run("starting on New Year's Day", years, "2026-01-01", "2028-01-02", 13, func(i int, _ date.Date) float64 { return 420000.75 + 3100*float64(i) }, monthly(4000)),
		run("starting in December", years, "2024-12-20", "2027-01-02", 7, func(i int, _ date.Date) float64 { return 90000 + 9000*float64(i%20) }, monthly(1500.5)),
		run("below the tax-free amount", years, "2025-03-01", "2027-01-02", 19, func(int, date.Date) float64 { return 120000 }, noDeposit),
		run("a balance below zero", years, "2024-02-01", "2026-01-02", 23, func(i int, _ date.Date) float64 { return -5000 + 800*float64(i) }, monthly(1000)),
		run("without parameters for the year", years[1:], "2024-06-01", "2025-01-02", 29, func(int, date.Date) float64 { return 250000 }, monthly(500)),
	}
	err := refvec.Write("isk_tax", "The tax on an ISK (pkg/swe ISKTax): every day gives the model the day's balance and deposits, and on 1 January it answers the tax on the year before.",
		refvec.Section{Name: "scenarios", About: "ISKTax.Apply called once for each of days, in order, with a fixed balance and deposits. A day is [day, balance, deposits, tax, tax_mean]. params are the yearly parameters from each date on. tax is the tax the model answers that day, 0 when it answers none. The model answers a mapped value: tax_mean is its Mean, 100 samples added up and divided by 100, which is what a balance changes by when only its mean is shown.", Vectors: scenarios},
	)
	if err != nil {
		t.Fatal(err)
	}
}
