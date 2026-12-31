package currency

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
)

// This file is part of the pefi reference recorder, not of pefigo. The recorder's patch renames
// pefigo's GetRate to getRate, and the GetRate here calls it, so that a recorded Client can log what it
// answered. A Client that isn't recorded behaves as before.

// RateAnswer is one answer to GetRate.
type RateAnswer struct {
	From, To string
	Rate     float64
	Err      error
}

// RateLog holds the first answer to every different question a Client was asked, in the order they
// were first asked.
type RateLog struct {
	Answers []RateAnswer
}

var rateLogs sync.Map // *Client to *RateLog

// rateServer stands for the address of a test's rate server in a recorded error, which is on a port
// that differs from run to run.
const rateServer = "http://rates.test"

// RecordRates makes c log every answer of GetRate from now on. A recorded Client never asks the real
// rate server: without a rate server of the test's own, it has no rate. The address of the test's
// server in an error is written as http://rates.test.
func (c *Client) RecordRates() *RateLog {
	log, _ := rateLogs.LoadOrStore(c, &RateLog{})
	return log.(*RateLog)
}

// GetRate returns the latest Exchange Rate from one currency to another: a rate fetched within the TTL,
// a newly fetched one, or when that fetch fails the last one fetched, however old. It fails only when
// no rate from one to the other was ever fetched.
func (c *Client) GetRate(ctx context.Context, from, to string) (float64, error) {
	v, recorded := rateLogs.Load(c)
	if !recorded {
		return c.getRate(ctx, from, to)
	}
	log := v.(*RateLog)
	for _, a := range log.Answers {
		if a.From == from && a.To == to {
			return a.Rate, a.Err
		}
	}
	a := RateAnswer{From: from, To: to}
	if c.baseURL == defaultBaseURL {
		a.Err = fmt.Errorf("no exchange rate from %s to %s was ever fetched: the reference recorder does not fetch rates", from, to)
	} else if a.Rate, a.Err = c.getRate(ctx, from, to); a.Err != nil {
		a.Err = errors.New(strings.ReplaceAll(a.Err.Error(), c.baseURL, rateServer))
	}
	log.Answers = append(log.Answers, a)
	return a.Rate, a.Err
}
