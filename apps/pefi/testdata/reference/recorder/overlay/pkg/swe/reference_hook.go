package swe

import (
	"context"
	"errors"
)

// This file is part of the pefi reference recorder, not of pefigo. It records what a Client's
// TaxData answers, so a recorded case can carry the tax data its numbers were worked out from.

// TaxNumberAnswer is one answer to TaxTableNumber.
type TaxNumberAnswer struct {
	Key    TaxTableNumberKey
	Number int
	Err    error
}

// TaxTableAnswer is one answer to TaxTable.
type TaxTableAnswer struct {
	Key  TaxTableKey
	Rows []TaxTableRow
	Err  error
}

// TaxDataLog holds the first answer to every different question a Client asked its TaxData, in the
// order they were first asked.
type TaxDataLog struct {
	Numbers []TaxNumberAnswer
	Tables  []TaxTableAnswer
}

// ErrNoFetch is the answer of a recorded Client that would have asked Skatteverket.
var ErrNoFetch = errors.New("the reference recorder does not fetch from Skatteverket")

type recordingTaxData struct {
	data TaxData
	log  *TaxDataLog
}

// RecordTaxData makes c log every answer of its TaxData from now on. A Client that fetches from
// Skatteverket answers ErrNoFetch instead, so a recording never depends on the network.
func (c *Client) RecordTaxData() *TaxDataLog {
	if r, ok := c.taxData.(recordingTaxData); ok {
		return r.log
	}
	log := &TaxDataLog{}
	c.taxData = recordingTaxData{data: c.taxData, log: log}
	return log
}

func (r recordingTaxData) TaxTableNumber(ctx context.Context, kommun, forsamling, year string, churchMember bool) (int, error) {
	key := TaxTableNumberKey{Kommun: kommun, Forsamling: forsamling, Year: year, ChurchMember: churchMember}
	for _, a := range r.log.Numbers {
		if a.Key == key {
			return a.Number, a.Err
		}
	}
	a := TaxNumberAnswer{Key: key, Err: ErrNoFetch}
	if _, fetches := r.data.(skatteverketTaxData); !fetches {
		a.Number, a.Err = r.data.TaxTableNumber(ctx, kommun, forsamling, year, churchMember)
	}
	r.log.Numbers = append(r.log.Numbers, a)
	return a.Number, a.Err
}

func (r recordingTaxData) TaxTable(ctx context.Context, tableNumber int, year string) ([]TaxTableRow, error) {
	key := TaxTableKey{Number: tableNumber, Year: year}
	for _, a := range r.log.Tables {
		if a.Key == key {
			return a.Rows, a.Err
		}
	}
	a := TaxTableAnswer{Key: key, Err: ErrNoFetch}
	if _, fetches := r.data.(skatteverketTaxData); !fetches {
		a.Rows, a.Err = r.data.TaxTable(ctx, tableNumber, year)
	}
	r.log.Tables = append(r.log.Tables, a)
	return a.Rows, a.Err
}

// TaxTableRowsFromSkatteverket reads rows as Skatteverket's open data gives them, the way the Client
// does when it fetches a Tax Table: the monthly amounts ("30B") first, then the percentages ("30%").
func TaxTableRowsFromSkatteverket(results []map[string]string) ([]TaxTableRow, error) {
	var rows []TaxTableRow
	for _, days := range []string{"30B", "30%"} {
		for _, result := range results {
			if result["antal dgr"] != days {
				continue
			}
			row, err := taxTableRowFromSkatteverket(result)
			if err != nil {
				return nil, err
			}
			rows = append(rows, row)
		}
	}
	return rows, nil
}
