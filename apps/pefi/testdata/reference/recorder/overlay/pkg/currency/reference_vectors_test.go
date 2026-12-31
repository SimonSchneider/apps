package currency_test

// This file is part of the pefi reference recorder, not of pefigo. It writes the vectors of
// currencies: conversion, formatting and the rate server's answer.

import (
	"testing"

	"github.com/SimonSchneider/pefigo/pkg/currency"
	"github.com/SimonSchneider/pefigo/pkg/refvec"
)

func TestReferenceVectorsCurrency(t *testing.T) {
	if !refvec.Recording() {
		t.Skip(refvec.OutEnv + " is not set")
	}
	type supportedVector struct {
		Code   string `json:"code"`
		Name   string `json:"name"`
		Format string `json:"format"`
		Known  bool   `json:"known"`
	}
	var supported []supportedVector
	for _, c := range currency.SupportedCurrencies() {
		supported = append(supported, supportedVector{Code: c.Code, Name: c.Name, Format: c.Format, Known: true})
	}
	for _, code := range []string{"NOK", "sek", "", "SEK "} {
		_, ok := currency.Get(code)
		supported = append(supported, supportedVector{Code: code, Known: ok})
	}

	type convertVector struct {
		Amount refvec.Num `json:"amount"`
		Rate   refvec.Num `json:"rate"`
		Result refvec.Num `json:"result"`
	}
	var converted []convertVector
	for _, pair := range [][2]float64{
		{100, 11.47}, {9.99, 10.47}, {0, 11.23}, {-250, 13.09}, {1234.56, 0.08904719501335708}, {100, 1}, {0.1, 3}, {12821.2479, 1.0 / 12}, {1999, 11.23 / 10.47},
		{49, 13.09 / 11.23}, {1e9, 0.0955}, {33.333333333333336, 11.23}, {100, 0},
	} {
		converted = append(converted, convertVector{Amount: refvec.Num(pair[0]), Rate: refvec.Num(pair[1]), Result: refvec.Num(currency.ConvertAmount(pair[0], pair[1]))})
	}

	type formatVector struct {
		Code  string     `json:"code"`
		Value refvec.Num `json:"value"`
		Text  string     `json:"text"`
	}
	var formatted []formatVector
	for _, c := range currency.SupportedCurrencies() {
		for _, f := range []float64{0, 0.4, 0.5, 1.5, 2.5, -0.4, -0.5, -1.5, 7, 42, 999, 999.5, 1000, 1234.5, 12345, 123456.49, 1234567.89, -1000, -1234567.89, 1e9, 12345678901} {
			formatted = append(formatted, formatVector{Code: c.Code, Value: refvec.Num(f), Text: c.FormatAmount(f)})
		}
	}

	type ratesVector struct {
		In    string                `json:"in"`
		Rates map[string]refvec.Num `json:"rates,omitempty"`
		Error string                `json:"error,omitempty"`
	}
	var rates []ratesVector
	for _, in := range []string{
		`{"amount":1.0,"base":"EUR","date":"2026-03-25","rates":{"SEK":11.47}}`,
		`{"amount":1.0,"base":"EUR","date":"2026-03-25","rates":{"SEK":11.47,"USD":1.08}}`,
		`{"rates":{"SEK":1e1}}`, `{"rates":{}}`, `{}`, `{"rates":null}`, `{"rates":{"SEK":"11.47"}}`, `{"rates":[11.47]}`, `not json`, ``, `[]`, `null`,
	} {
		v := ratesVector{In: in}
		got, err := currency.ParseRatesResponse([]byte(in))
		if err != nil {
			v.Error = err.Error()
		} else {
			v.Rates = map[string]refvec.Num{}
			for code, rate := range got {
				v.Rates[code] = refvec.Num(rate)
			}
		}
		rates = append(rates, v)
	}
	err := refvec.Write("currency", "Currencies (pkg/currency): which there are, converting an amount and showing one.",
		refvec.Section{Name: "supported", About: "The currencies there are, in the order the app lists them, and whether Get knows a code.", Vectors: supported},
		refvec.Section{Name: "convert", About: "ConvertAmount: the amount times the rate from its currency to the Default Currency.", Vectors: converted},
		refvec.Section{Name: "format", About: "Currency.FormatAmount: the value rounded half away from zero to a whole number, with the currency's separators and sign. The kronor separator is a no-break space (U+00A0), and its minus sign is U+2212.", Vectors: formatted},
		refvec.Section{Name: "parse_rates_response", About: "ParseRatesResponse: the rates in the rate server's answer, or the error. The error's words are Go's own.", Vectors: rates},
	)
	if err != nil {
		t.Fatal(err)
	}
}
