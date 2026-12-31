package ui_test

// This file is part of the pefi reference recorder, not of pefigo. It writes the vectors of what the
// forms parse and format: amounts, percentages and human numbers.

import (
	"fmt"
	"math/rand/v2"
	"strconv"
	"strings"
	"testing"

	"github.com/SimonSchneider/pefigo/pkg/refvec"
	"github.com/SimonSchneider/pefigo/pkg/ui"
)

type refParsed struct {
	In    string      `json:"in"`
	Value *refvec.Num `json:"value,omitempty"`
	Error string      `json:"error,omitempty"`
}

func refParse(ins []string, parse func(string) (float64, error)) []refParsed {
	var out []refParsed
	for _, in := range ins {
		v := refParsed{In: in}
		f, err := parse(in)
		if err != nil {
			v.Error = err.Error()
		} else {
			n := refvec.Num(f)
			v.Value = &n
		}
		out = append(out, v)
	}
	return out
}

// refExpression makes up an arithmetic expression of the given depth.
func refExpression(r *rand.Rand, depth int) string {
	number := func() string {
		switch r.IntN(6) {
		case 0:
			return strconv.Itoa(r.IntN(100000))
		case 1:
			return strconv.FormatFloat(float64(r.IntN(1000000))/100, 'f', -1, 64)
		case 2:
			return strconv.FormatFloat(float64(r.IntN(2000))/1000, 'f', -1, 64)
		case 3:
			return strconv.Itoa(r.IntN(10)) + "e" + strconv.Itoa(r.IntN(4))
		default:
			return strconv.Itoa(r.IntN(1000))
		}
	}
	if depth == 0 {
		if r.IntN(8) == 0 {
			return "-" + number()
		}
		return number()
	}
	space := func() string {
		if r.IntN(4) == 0 {
			return " "
		}
		return ""
	}
	left, right := refExpression(r, depth-1), refExpression(r, r.IntN(depth))
	expr := left + space() + string("+-*/"[r.IntN(4)]) + space() + right
	if r.IntN(3) == 0 {
		return "(" + expr + ")"
	}
	return expr
}

func TestReferenceVectorsAmounts(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	amounts := []string{
		// From pefigo's own tests.
		"0", "123", "1.5", "-42", "-0.5", "1e-10", "1e2", "  99  ", "1+2", "10-3", "2*3", "10/2", "1+2*3", "2*3+4", "10/2+3",
		"500+23+43", "500+23+43-294*1.23", "(1+2)*3", "2*(3+4)", "(100+50)*1.23", "((1+2)*3)+4", "-5", "-5+3", "5*-2", " 500 + 23 ",
		// More numbers, and what is not one.
		"+5", ".5", "5.", "-.5", "1e3", "1E3", "1e+3", "1.5e3", "0x10", "0b11", "1_000", "1,5", "1 000", "1 2", "Inf", "-Inf", "inf",
		"NaN", "nan", "1e400", "-1e400", "1e-400", "abc", "", " ", "\t12\n", "12kr", "12k", "1m", "50%", "kr 12", "١٢",
		// More expressions.
		"1+", "+", "-", "*2", "/2", "1++2", "1+-2", "1--2", "1-+2", "--1", "-(1+2)", "-(-3)", "(1+2", "1+2)", "()", "(())", "(5)", "((5))",
		"1//2", "1**2", "1/0", "0/0", "-1/0", "1/(2-2)", "2*(3", "2(3)", "(2)(3)", "1e3+1", "2e-3*4", "1-1e-2", "1e2e3", "1.2.3", "1.2.3+1",
		"1 + 2 * 3 - 4 / 5", "100*1.25", "0.1+0.2", "0.1*3", "1/3", "2/3*3", "10-3-2", "100/10/5", "2*3*4", "1-2*3-4", "(1-2)*(3-4)",
		"12 000+500", "1,5+2", "5 -3", "5- 3", "5 - -3", "- 5", "-5 + 3", "3*-(1+1)", "1+2=3", "a+b", "1+NaN", "1+Inf", "0x10+1", "1e400+1",
		"99999999999999999999+1", "0.30000000000000004-0.1", "25000*12/365", "49000*0.8/260*5", "((((1))))", "(1+(2*(3-(4/5))))",
	}
	r := rand.New(rand.NewPCG(7, 11))
	for i := 0; i < 120; i++ {
		amounts = append(amounts, refExpression(r, 1+r.IntN(3)))
	}
	type uncertainVector struct {
		In      string      `json:"in"`
		Encoded string      `json:"encoded,omitempty"`
		Mean    *refvec.Num `json:"mean,omitempty"`
		Error   string      `json:"error,omitempty"`
	}
	var uncertainVectors []uncertainVector
	for _, in := range []string{
		"100", "-5", "0", "1.5", "1e3", "12 000", "(1+2)*3", "500+23", "-5+3", "-(1+2)", ".5", "+5", "", " ", " 100", "abc", "-x", "-",
		"fixed(1)", "fixed(-2.5)", "fixed(1+2)", "uniform(1,2)", "uniform(1, 2)", "uniform(2,1)", "uniform(1,1)", "normal(10,2)", "normal(10, 2)",
		"normal(10,0)", "normal(10,-1)", "Fixed(1)", "gamma(1,2)", "fixed()", "fixed(1", "fixed", "1k", "(fixed(1))", "9fixed(1)",
	} {
		v := uncertainVector{In: in}
		value, err := ui.ParseUncertainValue(in)
		if err != nil {
			v.Error = err.Error()
		} else {
			mean := refvec.Num(value.Mean())
			v.Encoded, v.Mean = value.SafeEncode(), &mean
		}
		uncertainVectors = append(uncertainVectors, v)
	}
	err := refvec.Write("amounts", "What an amount field takes: a number, or arithmetic with + - * / and parentheses.",
		refvec.Section{Name: "parse_amount", About: "ui.ParseAmount: the value of what was typed, or the error.", Vectors: refParse(amounts, ui.ParseAmount)},
		refvec.Section{Name: "parse_uncertain_value", About: "ui.ParseUncertainValue: a value field takes an amount, which is a fixed value, or an encoded uncertain value. encoded is the value as it is stored, mean its mean.", Vectors: uncertainVectors},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func TestReferenceVectorsPercent(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	ins := []string{
		// From pefigo's own tests.
		"15", "7", "12.5", "99.9", "-5", "150", "0", " 40 ", "1e1", "", "  ", "abc", "15%", "NaN", "Inf", "-Inf", "1e400",
		// More.
		"0.1", "0.7", "1.1", "33.3333", "33.333333333333336", "99.99", "100", "100.0", "1e-3", "1e-20", "1E2", "-0", "+5", ".5", "5.", "12,5",
		"0x10", "1_0", "1 0", "\t7\n", "5+5", "0.07", "0.57", "0.58", "1.15", "2.675", "8.2", "17.3", "64.1", "123456789.123456789", "1e21", "1e22", "1e300",
		"4.35", "0.000001", "56.7", "inf", "nan", "infinity", "0.1e1", "1e-400",
	}
	r := rand.New(rand.NewPCG(3, 5))
	for i := 0; i < 150; i++ {
		ins = append(ins, strconv.FormatFloat(float64(r.IntN(100000))/float64([]int{1, 10, 100, 1000}[r.IntN(4)]), 'f', -1, 64))
	}
	type formatVector struct {
		Fraction refvec.Num  `json:"fraction"`
		Text     string      `json:"text"`
		Back     *refvec.Num `json:"back,omitempty"`
		Error    string      `json:"error,omitempty"`
	}
	fractions := []float64{
		0.15, 0.07, 0.125, 0.999, -0.05, 1.5, 0, 0.4, 0.1, // from pefigo's own tests
		1.0 / 3, 2.0 / 3, 0.29, 0.57, 0.58, 0.0115, 1e-12, 1e-11, 1e-13, 5e-13, 4.9e-13, 1.23456789012345, 123.456, -1e-13, 1e6, 1e15, 1e20, 0.07 * 3, 0.1 + 0.2,
	}
	for i := 0; i <= 10000; i += 83 {
		f, err := strconv.ParseFloat(fmt.Sprintf("%de-4", i), 64)
		if err != nil {
			t.Fatal(err)
		}
		fractions = append(fractions, f)
	}
	for i := 0; i < 80; i++ {
		fractions = append(fractions, r.Float64()*[]float64{1, 1, 0.1, 2, -1}[r.IntN(5)])
	}
	var formatted []formatVector
	for _, f := range fractions {
		v := formatVector{Fraction: refvec.Num(f), Text: ui.FormatPercent(f)}
		back, err := ui.ParsePercent(v.Text)
		if err != nil {
			v.Error = err.Error()
		} else {
			n := refvec.Num(back)
			v.Back = &n
		}
		formatted = append(formatted, v)
	}
	err := refvec.Write("percent", "A percentage as typed and the fraction that is stored: 15 is 0.15.",
		refvec.Section{Name: "parse_percent", About: "ui.ParsePercent: the fraction of what was typed, or the error. It moves the decimal point in the text instead of dividing by 100, so 99.9 is 0.999.", Vectors: refParse(ins, ui.ParsePercent)},
		refvec.Section{Name: "format_percent", About: "ui.FormatPercent: the text of a fraction, with at most 10 decimals. back is what ParsePercent reads from that text.", Vectors: formatted},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func TestReferenceVectorsHumanNumbers(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type intVector struct {
		In    string `json:"in"`
		Given bool   `json:"given"`
		Value *int64 `json:"value,omitempty"`
		Error string `json:"error,omitempty"`
	}
	type textVector struct {
		Value refvec.Num `json:"value"`
		Text  string     `json:"text"`
	}
	parse := ui.ParseNullable(ui.ParseHumanNumber(ui.ParseInt64))
	var ints []intVector
	for _, in := range []string{
		"", " ", "0", "100", "10000", "-3", "+7", "5k", "5K", "2m", "2M", "-3k", "0k", "k", "m", "K", "10kk", "1km", "1 k", " 5k", "5k ", "1.5k", "1,5k",
		"1e3", "abc", "12b", "007", "9223372036854775807", "9223372036854775808", "9223372036854776k", "9223372036855m", "100000k", "١٢",
	} {
		v := intVector{In: in}
		got, err := parse(in)
		switch {
		case err != nil:
			v.Error = err.Error()
		case got != nil:
			v.Given, v.Value = true, got
		}
		ints = append(ints, v)
	}
	var texts []textVector
	for _, f := range []float64{
		0, 1, -1, 12, 123, 999, 999.4, 999.5, 1000, 1000.49, 1234.5, 12345, 123456, 1234567, 1234567.89, -999, -999.5, -1000, -1234567.89,
		0.4, 0.5, 0.49999999999999994, 1.5, 2.5, -0.4, -0.5, -1.5, -2.5, 1e9, 1e12, 123456789012345, 9007199254740993, 1e18, -1e18,
	} {
		texts = append(texts, textVector{Value: refvec.Num(f), Text: ui.FormatWithThousands(f)})
	}
	if !strings.Contains(texts[13].Text, ",") {
		t.Fatalf("FormatWithThousands(%v) = %q", texts[13].Value, texts[13].Text)
	}
	err := refvec.Write("human_numbers", "Whole numbers typed with k or m for thousands and millions, and numbers shown with thousands separators.",
		refvec.Section{Name: "parse_samples", About: "The samples field of a Forecast: ui.ParseNullable(ui.ParseHumanNumber(ui.ParseInt64)). given is false for an empty field. A number too large for 64 bits wraps around, as Go's int64 does.", Vectors: ints},
		refvec.Section{Name: "format_with_thousands", About: "ui.FormatWithThousands: the value rounded half away from zero, with a comma between thousands.", Vectors: texts},
	)
	if err != nil {
		t.Fatal(err)
	}
}
