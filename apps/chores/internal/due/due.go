// Package due works out when a chore is due, for calendars. web/src/due.ts does
// the same for the app: testdata/due.json has cases that both have to pass.
package due

import (
	"strconv"
	"strings"
	"time"
)

// Chore is what counts for that, see internal/schema.
type Chore struct {
	Repeat    string   `json:"repeat"`
	Interval  float64  `json:"interval"`
	On        string   `json:"on"`
	Date      string   `json:"date"`
	CreatedOn string   `json:"createdOn"`
	Times     *float64 `json:"times"`
	MovedTo   string   `json:"movedTo"`
	MovedFrom string   `json:"movedFrom"`
}

// Done is when a chore was last done.
type Done struct {
	Day string `json:"day"`
	Due string `json:"due"`
}

// Next returns the day on which a chore that was done count times is due, or ""
// if there's nothing left to do.
func Next(c Chore, last *Done, count int) string {
	if c.Repeat == "" && count > 0 || c.Times != nil && float64(count) >= *c.Times {
		return ""
	}
	from := ""
	if last != nil {
		from = last.Day
	}
	if c.MovedTo != "" && c.MovedFrom == from {
		return c.MovedTo
	}
	start := c.Date
	if start == "" {
		start = c.CreatedOn
	}
	switch c.Repeat {
	case "days":
		if last != nil {
			return add(last.Day, max(1, int(c.Interval)))
		}
	case "on":
		after := add(start, -1)
		if last != nil {
			after = max(last.Day, last.Due)
		}
		if next := following(c.On, after); next != "" {
			return next
		}
		if last != nil {
			return add(last.Day, 1)
		}
	}
	return start
}

func add(day string, days int) string {
	t, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return day
	}
	return t.AddDate(0, 0, days).Format(time.DateOnly)
}

// following returns the first of the days after another, or "" if they make no sense.
func following(on, after string) string {
	t, err := time.Parse(time.DateOnly, after)
	parts := strings.Fields(on)
	if err != nil || len(parts) < 2 {
		return ""
	}
	switch parts[0] {
	case "week":
		for i := 1; i <= 7; i++ {
			day := t.AddDate(0, 0, i)
			number := strconv.Itoa((int(day.Weekday())+6)%7 + 1)
			for _, p := range parts[1:] {
				if p == number {
					return day.Format(time.DateOnly)
				}
			}
		}
	case "month":
		n, err := strconv.Atoi(parts[1])
		if err != nil || n < 1 || n > 31 {
			return ""
		}
		for i := range 2 {
			if day := within(t.Year(), int(t.Month())+i, n); day > after {
				return day
			}
		}
	case "year":
		d, err := time.Parse(time.DateOnly, "2000-"+parts[1]) // a leap year
		if err != nil {
			return ""
		}
		for i := range 2 {
			if day := within(t.Year()+i, int(d.Month()), d.Day()); day > after {
				return day
			}
		}
	}
	return ""
}

// within returns a day of a month, or its last one if the month is shorter.
func within(year, month, day int) string {
	last := time.Date(year, time.Month(month+1), 0, 0, 0, 0, 0, time.UTC)
	return last.AddDate(0, 0, min(day, last.Day())-last.Day()).Format(time.DateOnly)
}
