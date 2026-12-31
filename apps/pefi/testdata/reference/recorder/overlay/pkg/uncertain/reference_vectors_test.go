package uncertain

// This file is part of the pefi reference recorder, not of pefigo. It writes the vectors of stored
// values: how they are encoded and decoded, their means and their arithmetic.

import (
	"math"
	"math/rand/v2"
	"testing"

	"github.com/SimonSchneider/pefigo/pkg/refvec"
)

func TestReferenceVectorsValues(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type decodeVector struct {
		In           string       `json:"in"`
		Distribution string       `json:"distribution,omitempty"`
		Params       []refvec.Num `json:"params,omitempty"`
		Encoded      string       `json:"encoded,omitempty"`
		Simple       string       `json:"simple,omitempty"`
		Mean         *refvec.Num  `json:"mean,omitempty"`
		Fixed        *bool        `json:"fixed,omitempty"`
		Zero         *bool        `json:"zero,omitempty"`
		Error        string       `json:"error,omitempty"`
	}
	params := func(v Value) []refvec.Num {
		switch v.Distribution {
		case DistFixed:
			return refvec.Nums(v.Fixed.Value)
		case DistUniform:
			return refvec.Nums(v.Uniform.Min, v.Uniform.Max)
		case DistNormal:
			return refvec.Nums(v.Normal.Mean, v.Normal.Stddev)
		}
		return nil
	}
	var decoded []decodeVector
	for _, in := range []string{
		"fixed(1)", "fixed(1.5)", "fixed(-1.5)", // from pefigo's own tests
		"fixed(0)", "fixed(-0)", "fixed( 2 )", "fixed(\n3\n)", "fixed(1e3)", "fixed(1E3)", "fixed(0.1)", "fixed(1e21)", "fixed(1e-7)", "fixed(123456789.125)",
		"fixed(0.30000000000000004)", "fixed(1_000)", "fixed(0x10)", "fixed(+5)", "fixed(.5)", "fixed(5.)", "fixed(NaN)", "fixed(Inf)", "fixed(-Inf)", "fixed(1e400)",
		"uniform(1,2)", "uniform(1, 2)", "uniform( 1 , 2 )", "uniform(-5,5)", "uniform(2,1)", "uniform(1,1)", "uniform(0,0)", "uniform(1e3,2e3)", "uniform(0.8,1.2)",
		"normal(0,1)", "normal(10,2)", "normal(10, 2)", "normal(10,0)", "normal(10,-1)", "normal(1.5,0.25)", "normal(-100,15.5)",
		"fixed", "fixed(", "fixed()", "fixed( )", "fixed(abc)", "fixed(1", "fixed(1,2)", "fixed(1)garbage", "fixed(1))", "fixed((1))", "Fixed(1)", "FIXED(1)", " fixed(1)",
		"uniform(1)", "uniform(1,2", "uniform(,2)", "uniform(1,)", "uniform(1,2,3)", "uniform(1;2)", "normal(,1)", "normal(1)", "normal(1,2,3)",
		"gamma(1,2)", "empirical(1,2)", "mapped()", "(1)", "", "1", "100", "abc",
	} {
		v := decodeVector{In: in}
		value, err := Decode(in)
		if err != nil {
			v.Error = err.Error()
		} else {
			mean, fixed, zero := refvec.Num(value.Mean()), value.IsFixed(), value.Zero()
			v.Distribution, v.Params, v.Mean, v.Fixed, v.Zero = string(value.Distribution), params(value), &mean, &fixed, &zero
			v.Encoded, v.Simple = value.SafeEncode(), value.SimpleEncode()
		}
		decoded = append(decoded, v)
	}

	type encodeVector struct {
		Distribution string       `json:"distribution"`
		Params       []refvec.Num `json:"params"`
		Encoded      string       `json:"encoded"`
		Simple       string       `json:"simple"`
		Back         []refvec.Num `json:"back,omitempty"`
		Error        string       `json:"error,omitempty"`
	}
	r := rand.New(rand.NewPCG(5, 8))
	numbers := []float64{
		0, 1, -1, 0.1, 0.2, 0.30000000000000004, 1.0 / 3, 2.0 / 3, 1e-7, 1e-6, 1.5e-10, 5e-324, 123456789.125, 1e15, 1e20, 1e21, 1e22, 1.2345e25,
		9007199254740993, 1.7976931348623157e308, -2.5e-9, 100, 25000, 12345.67, 0.07, 0.085,
	}
	for i := 0; i < 40; i++ {
		numbers = append(numbers, math.Round((r.Float64()-0.3)*math.Pow(10, float64(r.IntN(12)-3))*1e6)/1e6)
	}
	var encoded []encodeVector
	add := func(value Value) {
		v := encodeVector{Distribution: string(value.Distribution), Params: params(value), Simple: value.SimpleEncode()}
		var err error
		if v.Encoded, err = value.Encode(); err != nil {
			v.Error = err.Error()
		} else if back, err := Decode(v.Encoded); err != nil {
			v.Error = err.Error()
		} else {
			v.Back = params(back)
		}
		encoded = append(encoded, v)
	}
	for _, f := range numbers {
		add(NewFixed(f))
	}
	for i := 0; i+1 < len(numbers); i += 3 {
		add(NewUniform(math.Min(numbers[i], numbers[i+1]), math.Max(numbers[i], numbers[i+1])))
		add(NewNormal(numbers[i], math.Abs(numbers[i+1])))
	}
	add(NewFixed(math.NaN()))
	add(NewFixed(math.Inf(1)))
	add(Value{Distribution: DistEmpirical, Samples: []float64{1, 2}})
	add(NewMapped(func(*Config) float64 { return 1 }))
	add(Value{})

	type meanVector struct {
		Value      refvec.Num `json:"value"`
		MappedMean refvec.Num `json:"mapped_mean"`
		Same       bool       `json:"same"`
	}
	var means []meanVector
	for _, f := range append(numbers, 0.7, 1.1, 4.35, 31250, 31250.5, 33333.333333333336, 19482.75, 5416.666666666664, 1e300) {
		mean := NewMapped(func(*Config) float64 { return f }).Mean()
		means = append(means, meanVector{Value: refvec.Num(f), MappedMean: refvec.Num(mean), Same: mean == f})
	}

	type empiricalVector struct {
		Samples []refvec.Num `json:"samples"`
		Mean    refvec.Num   `json:"mean"`
	}
	var empirical []empiricalVector
	for _, samples := range [][]float64{{}, {5}, {1, 2}, {0.1, 0.2, 0.3}, {0.3, 0.2, 0.1}, {1e16, 1, -1e16}, {1e16, -1e16, 1}, {0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1}} {
		empirical = append(empirical, empiricalVector{Samples: refvec.Nums(samples...), Mean: refvec.Num(Value{Distribution: DistEmpirical, Samples: samples}.Mean())})
	}
	for _, n := range []int{100, 137, 1000} {
		for _, f := range []float64{0.1, 0.7, 31250.5, 19482.75, 1.0 / 3} {
			samples := make([]float64, n)
			for i := range samples {
				samples[i] = f
			}
			empirical = append(empirical, empiricalVector{Samples: refvec.Nums(f, float64(n)), Mean: refvec.Num(Value{Distribution: DistEmpirical, Samples: samples}.Mean())})
		}
	}

	type opVector struct {
		Op     string      `json:"op"`
		A      refvec.Num  `json:"a"`
		B      refvec.Num  `json:"b"`
		Result *refvec.Num `json:"result,omitempty"`
		Panic  string      `json:"panic,omitempty"`
	}
	cfg := NewConfig(0, 100)
	ops := []struct {
		name string
		do   func(a, b Value) Value
	}{
		{"add", func(a, b Value) Value { return a.Add(cfg, b) }},
		{"sub", func(a, b Value) Value { return a.Sub(cfg, b) }},
		{"mul", func(a, b Value) Value { return a.Mul(cfg, b) }},
		{"div", func(a, b Value) Value { return a.Div(cfg, b) }},
		{"pow", func(a, b Value) Value { return a.Pow(cfg, b) }},
	}
	pairs := [][2]float64{
		{0.1, 0.2}, {1, 3}, {2, 3}, {10, 0}, {0, 0}, {-1, 0}, {1.07, 1.0 / 365}, {1.05, 1.0 / 365}, {1, 1.0 / 365}, {0.98, 1.0 / 365}, {2, 10}, {2, 0.5}, {-8, 1.0 / 3},
		{-2, 3}, {-2, 2}, {-2, -1}, {0, -1}, {0, 0.5}, {1e308, 10}, {1e-320, 0.5}, {100000, 1.0001916}, {123456.78, 0.000185}, {5416.666666666664, 12},
	}
	var arithmetic []opVector
	for _, op := range ops {
		for _, pair := range pairs {
			v := opVector{Op: op.name, A: refvec.Num(pair[0]), B: refvec.Num(pair[1])}
			v.Panic = refvec.Panic(func() {
				result := op.do(NewFixed(pair[0]), NewFixed(pair[1]))
				if !result.IsFixed() {
					t.Fatalf("%s of two fixed values is %s", op.name, result.Distribution)
				}
				n := refvec.Num(result.Fixed.Value)
				v.Result = &n
			})
			arithmetic = append(arithmetic, v)
		}
	}

	type quantileVector struct {
		Distribution string       `json:"distribution"`
		Params       []refvec.Num `json:"params"`
		P            []refvec.Num `json:"p"`
		Quantiles    []refvec.Num `json:"quantiles"`
	}
	ps := []float64{0, 0.05, 0.1, 0.2, 0.25, 0.5, 0.75, 0.8, 0.9, 0.95, 1}
	var quantiles []quantileVector
	for _, value := range []Value{
		NewFixed(5), NewUniform(1, 2), NewUniform(-100, 300), NewNormal(0, 1), NewNormal(10, 2), NewNormal(25000, 3750),
		{Distribution: DistEmpirical, Samples: []float64{3, 1, 2}}, {Distribution: DistEmpirical, Samples: []float64{10, 20, 30, 40}},
		{Distribution: DistEmpirical, Samples: []float64{7}}, {Distribution: DistEmpirical, Samples: []float64{5, 1, 9, 3, 7, 2, 8, 4, 6, 0, 10}},
	} {
		v := quantileVector{Distribution: string(value.Distribution), Params: params(value), P: refvec.Nums(ps...)}
		if value.Distribution == DistEmpirical {
			v.Params = refvec.Nums(value.Samples...)
		}
		q := value.Quantiles()
		for _, p := range ps {
			v.Quantiles = append(v.Quantiles, refvec.Num(q(p)))
		}
		quantiles = append(quantiles, v)
	}

	err := refvec.Write("uncertain_values", "A stored value (pkg/uncertain): fixed(x), uniform(min,max) or normal(mean,stddev). While a Forecast runs a value can also be empirical (a list of samples) or mapped (a function that gives a sample).",
		refvec.Section{Name: "decode", About: "Decode: what a stored text is, or the error. params are the value for fixed, min and max for uniform, mean and stddev for normal. encoded is how it is stored again and simple how a form shows it. fixed is IsFixed and zero is Zero.", Vectors: decoded},
		refvec.Section{Name: "encode", About: "Encode and SimpleEncode of a value: numbers are written in full without an exponent. back are the params Decode reads from encoded.", Vectors: encoded},
		refvec.Section{Name: "mapped_mean", About: "Mean of a mapped value that always gives value: 100 samples added up one by one from 0, divided by 100. same says whether that is exactly value. A gross Salary's net pay, a converted or yearly Bill and a capped Transfer are mapped values.", Vectors: means},
		refvec.Section{Name: "empirical_mean", About: "Mean of an empirical value: its samples added up in order from 0, divided by how many there are, and 0 without samples. After the first eight vectors, samples is [x, n] and stands for x repeated n times.", Vectors: empirical},
		refvec.Section{Name: "fixed_arithmetic", About: "Add, Sub, Mul, Div and Pow of two fixed values: a fixed value with the result of the float64 operation. Pow panics for a negative base with an exponent that is not whole.", Vectors: arithmetic},
		refvec.Section{Name: "quantiles", About: "Quantiles at each p. For an empirical value params are its samples, and the quantile is interpolated between the sorted samples. A normal value uses the inverse error function, so the last digits depend on its implementation.", Vectors: quantiles},
	)
	if err != nil {
		t.Fatal(err)
	}
}
