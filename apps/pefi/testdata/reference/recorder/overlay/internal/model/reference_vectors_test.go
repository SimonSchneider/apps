package model

// This file is part of the pefi reference recorder, not of pefigo. It writes the vectors of dates,
// date patterns and durations.

import (
	"math/rand/v2"
	"strings"
	"testing"

	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/refvec"
	"github.com/SimonSchneider/pefigo/pkg/ui"
)

func TestReferenceVectorsDates(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type dayVector struct {
		Days  int64  `json:"days"`
		Date  string `json:"date"`
		Year  int    `json:"year"`
		Month int    `json:"month"`
		Day   int    `json:"day"`
	}
	type parseVector struct {
		In    string `json:"in"`
		Days  *int64 `json:"days,omitempty"`
		Error string `json:"error,omitempty"`
	}
	var days []int64
	span := func(from, to string) {
		for d := genDate2(from); d <= genDate2(to); d++ {
			days = append(days, int64(d))
		}
	}
	days = append(days, 0, 1, -1, 58, 59, 60, 365, 366, 730, 731, 1096)
	span("1899-12-30", "1900-01-02")
	span("1900-02-27", "1900-03-02")
	span("1969-12-30", "1970-01-02")
	span("1999-12-30", "2000-01-02")
	span("2000-02-27", "2000-03-02")
	span("2023-12-25", "2024-03-05")
	span("2024-12-28", "2025-01-03")
	span("2025-02-26", "2025-03-02")
	span("2027-12-30", "2028-03-01")
	span("2099-12-30", "2100-03-02")
	span("2399-12-31", "2400-03-01")
	span("0001-01-01", "0001-01-02")
	span("9999-12-30", "9999-12-31")
	r := rand.New(rand.NewPCG(1, 2))
	for i := 0; i < 300; i++ {
		days = append(days, int64(r.IntN(240000)-40000))
	}
	var dayVectors []dayVector
	for _, n := range days {
		d := date.Date(n)
		dayVectors = append(dayVectors, dayVector{Days: n, Date: d.String(), Year: d.Year(), Month: int(d.Month()), Day: d.Day()})
		back, err := date.ParseDate(d.String())
		if err != nil || back != d {
			t.Fatalf("%d is %s, which parses as %d (%v)", n, d, back, err)
		}
	}
	var parseVectors []parseVector
	for _, in := range []string{
		"2024-02-29", "1970-01-01", "1969-12-31", "2026-12-31", "0001-01-01", "9999-12-31",
		"2023-02-29", "2024-02-30", "2024-04-31", "2024-13-01", "2024-00-10", "2024-01-00", "2024-01-32",
		"2024-2-3", "24-01-01", "20240101", "2024/01/01", "01-02-2024", "2024-01-01T00:00:00Z", "2024-01-01 ", " 2024-01-01",
		"", "today", "2024-01", "-2024-01-01", "+2024-01-01", "2024-01-01-01",
	} {
		v := parseVector{In: in}
		d, err := date.ParseDate(in)
		if err != nil {
			v.Error = err.Error()
		} else {
			n := int64(d)
			v.Days = &n
		}
		parseVectors = append(parseVectors, v)
	}
	err := refvec.Write("dates", "A date is a whole number of days since 1970-01-01, written YYYY-MM-DD (goslu's date.Date).",
		refvec.Section{Name: "days", About: "The date of a number of days, and its year, month and day. Parsing date gives days back.", Vectors: dayVectors},
		refvec.Section{Name: "parse", About: "date.ParseDate: the days of a text, or the error. The error's words are Go's own; that it fails is what matters.", Vectors: parseVectors},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func genDate2(s string) date.Date {
	d, err := date.ParseDate(s)
	if err != nil {
		panic(err)
	}
	return d
}

func TestReferenceVectorsDatePatterns(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type matchVector struct {
		Pattern string `json:"pattern"`
		Matches string `json:"matches,omitempty"`
		Count   *int   `json:"count,omitempty"`
		Panic   string `json:"panic,omitempty"`
	}
	type validVector struct {
		Pattern string `json:"pattern"`
		Valid   bool   `json:"valid"`
		Error   string `json:"error,omitempty"`
	}
	patterns := []string{
		"*-*-*", "*-*-25", "*-*-01", "*-*-1", "*-*-28", "*-*-29", "*-*-30", "*-*-31", "*-*/2-15", "*-*/3-01", "*-*/1-01",
		"*-01-01", "*-1-1", "*-06-30", "*-02-29", "*-12-31", "*/2-03-10", "*/4-02-29", "*/2-*/2-*/2", "*-*-*/7", "*-*-*/14",
		"*-*-*/2", "*-*-*/31", "*-*-*/1", "*-*/12-*", "*-*/2-*", "2024-*-*", "2025-*-15", "2024-02-29", "2025-03-15", "2026-01-01",
		"2024-2-29", "02024-02-29", "*-*-001", "*-*-00", "*-*-0", "*-*-32", "*-13-01", "*-00-01", "0-0-0",
		"*-*-*/0", "*-*-*/", "*-*-*/x", "*-*-*/-1", "*-*-*/07", "*-*-+1", "*-*- 1", "*-*-1 ", "*-*-L", "*-*-1,15", "*-*-1-5",
		"x-y-z", "*-*", "", "*", "*-*-*-*", "**-*-*", "*/2-*-01", "*-*/3-31", "-*-*-01", "*-*-*/5", "*-*/6-30",
	}
	from, to := genDate2("2023-12-25"), genDate2("2026-03-05")
	var matchVectors []matchVector
	var validVectors []validVector
	for _, pattern := range patterns {
		v := matchVector{Pattern: pattern}
		var bits strings.Builder
		count := 0
		v.Panic = refvec.Panic(func() {
			for d := from; d <= to; d++ {
				if date.Cron(pattern).Matches(d) {
					bits.WriteByte('1')
					count++
				} else {
					bits.WriteByte('0')
				}
			}
		})
		if v.Panic == "" {
			v.Matches, v.Count = bits.String(), &count
		}
		matchVectors = append(matchVectors, v)
		valid := validVector{Pattern: pattern, Valid: validDatePattern(date.Cron(pattern))}
		if err := datePatternError("recurrence", date.Cron(pattern)); err != nil {
			valid.Error = err.Error()
		}
		validVectors = append(validVectors, valid)
	}
	err := refvec.Write("date_patterns", "A date pattern (goslu's date.Cron) says which days something happens on: year-month-day, each *, */n or a number.",
		refvec.Section{Name: "matches", About: "Cron.Matches on every day from 2023-12-25 to 2026-03-05: matches has one character per day, 1 for a day that matches, and count is how many do. A pattern that is not three parts panics. The app only matches patterns that are valid.", Vectors: matchVectors},
		refvec.Section{Name: "valid", About: "Whether pefigo accepts the pattern when it is saved (validDatePattern), and the error of datePatternError for a field called recurrence.", Vectors: validVectors},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func TestReferenceVectorsDurations(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type parseVector struct {
		In    string `json:"in"`
		Days  *int64 `json:"days,omitempty"`
		Error string `json:"error,omitempty"`
	}
	type formatVector struct {
		Days int64  `json:"days"`
		Text string `json:"text"`
	}
	parsed := func(ins []string, parse func(string) (date.Duration, error)) []parseVector {
		var out []parseVector
		for _, in := range ins {
			v := parseVector{In: in}
			d, err := parse(in)
			if err != nil {
				v.Error = err.Error()
			} else {
				n := int64(d)
				v.Days = &n
			}
			out = append(out, v)
		}
		return out
	}
	durations := parsed([]string{
		"1d", "7d", "1w", "2w", "1m", "3m", "1y", "10y", "1y2m3w4d", "4d3w2m1y", "1y1y", "1w1w1d", "365d", "0d", "000d", "12m",
		"-5d", "-1y6m", "-0d", "1D", "1Y2M", "1W", "", "d", "1", "10", "1x", "1.5d", " 1d", "1d ", "+1d", "1d-1d", "--1d", "y1", "1dd", "1 d",
		"9223372036854775807d", "9223372036854775808d", "30000000000000000y",
	}, date.ParseDuration)
	var formatted []formatVector
	for _, n := range []int64{0, 1, 2, 6, 7, 8, 13, 14, 29, 30, 31, 37, 59, 60, 61, 90, 180, 364, 365, 366, 372, 395, 400, 730, 731, 800, 1000, 3650, 36500, -1, -7, -45, -365, -400} {
		formatted = append(formatted, formatVector{Days: n, Text: date.Duration(n).String()})
	}
	offsets := parsed([]string{"+20", "20", "-5", "0", "+0", "-0", " 7 ", "\t7", "007", "", " ", "1.5", "abc", "1d", "+-5", "5+", "1e2", "9223372036854775807", "9223372036854775808"}, ui.ParseDays)
	var offsetTexts []formatVector
	for _, n := range []int64{20, -5, 0, 1, -1, 365, -400} {
		offsetTexts = append(offsetTexts, formatVector{Days: n, Text: ui.FormatDays(date.Duration(n))})
	}
	err := refvec.Write("durations", "A duration is a whole number of days (goslu's date.Duration). A week is 7 days, a month 30 and a year 365.",
		refvec.Section{Name: "parse", About: "date.ParseDuration: the days of a text such as 1y2m3w4d, or the error.", Vectors: durations},
		refvec.Section{Name: "format", About: "Duration.String: the text of a number of days. 0 days is the empty text.", Vectors: formatted},
		refvec.Section{Name: "parse_days", About: "ui.ParseDays: the days an entry is after its Event's date, as typed, or the error.", Vectors: offsets},
		refvec.Section{Name: "format_days", About: "ui.FormatDays: days after an Event's date, with their sign.", Vectors: offsetTexts},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func TestReferenceVectorsStartupShareState(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type stateVector struct {
		Changes  [][]any    `json:"changes"`
		AsOf     date.Date  `json:"as_of"`
		Owned    refvec.Num `json:"shares_owned"`
		AvgPrice refvec.Num `json:"avg_purchase_price_per_share"`
	}
	r := rand.New(rand.NewPCG(31, 37))
	lists := [][][2]float64{
		{{100, 1000}},
		{{100, 1000}, {300, 9000}},
		{{100, 1000}, {-40, 20000}},
		{{100, 1000}, {-100, 0}, {50, 2500}},
		{{100, 1000}, {-150, 0}, {50, 2500}},
		{{-50, 0}, {100, 1000}},
		{{-50, 0}, {30, 900}},
		{{100, 0}, {100, 5000}},
		{{0, 500}, {100, 1000}},
		{{100, 1000}, {300, 9000}, {-200, 0}, {250, 12345.67}, {-450, 0}, {10, 99.99}},
		{},
	}
	for i := 0; i < 15; i++ {
		var list [][2]float64
		for j := 0; j < 2+r.IntN(6); j++ {
			if r.IntN(3) == 0 {
				list = append(list, [2]float64{-float64(50 * (1 + r.IntN(20))), 0})
			} else {
				n := float64(50 * (1 + r.IntN(40)))
				list = append(list, [2]float64{n, float64(int(n*r.Float64()*20000)) / 100})
			}
		}
		lists = append(lists, list)
	}
	var states []stateVector
	first := genDate2("2024-03-01")
	for _, list := range lists {
		var changes []ShareChange
		var shown [][]any
		for i, c := range list {
			day := first.Add(date.Duration(i*45) * date.Day)
			changes = append(changes, ShareChange{Date: day, DeltaShares: c[0], TotalPrice: c[1]})
			shown = append(shown, []any{day, refvec.Num(c[0]), refvec.Num(c[1])})
		}
		asOfs := []date.Date{first.Add(-date.Day), first, first.Add(date.Duration(len(list)*45) * date.Day)}
		if len(list) > 2 {
			asOfs = append(asOfs, first.Add(89*date.Day), first.Add(90*date.Day))
		}
		for _, asOf := range asOfs {
			owned, price := DeriveShareState(changes, asOf)
			states = append(states, stateVector{Changes: shown, AsOf: asOf, Owned: refvec.Num(owned), AvgPrice: refvec.Num(price)})
		}
	}
	var postMoney [][]refvec.Num
	for _, c := range [][3]float64{
		{1e6, 1000, 0}, {4e6, 1000, 1e6}, {2e6, 10000, 500000}, {1e6, 0, 250000}, {0, 1000, 250000}, {1e6, -5, 0}, {3e6, 30000, 600000}, {123456789.5, 987654, 2500000}, {0, 0, 0},
	} {
		valuation, shares := PostMoneyValuationAndShares(c[0], c[1], c[2])
		postMoney = append(postMoney, refvec.Nums(c[0], c[1], c[2], valuation, shares))
	}
	err := refvec.Write("startup_share_state", "What a Startup Share account holds on a day (internal/model), worked out from its share changes and rounds.",
		refvec.Section{Name: "derive_share_state", About: "DeriveShareState: the shares owned and what they cost on average per share, from the share changes dated on or before as_of, in the order given. A change is [date, delta shares, total price].", Vectors: states},
		refvec.Section{Name: "post_money", About: "PostMoneyValuationAndShares as [valuation, pre-money shares, investment, post-money valuation, post-money shares].", Vectors: postMoney},
	)
	if err != nil {
		t.Fatal(err)
	}
}
