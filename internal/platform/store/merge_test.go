package store

import (
	"testing"
	"time"
)

func TestClockIncreasesWhenTimeDoesNot(t *testing.T) {
	var c Clock
	now := time.UnixMilli(1_700_000_000_000)
	a, b, back := c.Next(now), c.Next(now), c.Next(now.Add(-time.Hour))
	if !(a < b && b < back) {
		t.Fatal("stamps out of order:", a, b, back)
	}
	if !stampPattern.MatchString(a) || !StampTime(a).Equal(now) {
		t.Fatal("bad stamp", a)
	}
}
