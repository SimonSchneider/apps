// Package clock is the clock of the pefi reference recorder. It is not part of goslu: record.sh adds
// it to a local copy of goslu, so that goslu's date.Today, its IDs and pefigo's own code all read the
// same clock.
//
// Without PEFI_REFERENCE_TODAY it is the real clock and nothing changes. With it set to a day
// (YYYY-MM-DD), the clock is fixed: Now starts at noon UTC of that day and moves one millisecond
// ahead every time it is called, so that what is saved later still has a later time, and running the
// same steps again gives the same times. Read gives the time without moving it. IDs then come from a
// fixed sequence instead of crypto/rand.
package clock

import (
	"os"
	"sync"
	"time"
)

// Env is the environment variable that fixes the clock.
const Env = "PEFI_REFERENCE_TODAY"

var (
	mu    sync.Mutex
	fixed bool
	base  time.Time
	ticks int64
	state uint64
)

func init() {
	if day := os.Getenv(Env); day != "" {
		if err := Set(day); err != nil {
			panic(Env + ": " + err.Error())
		}
	}
}

// Set fixes the clock at noon UTC of day (YYYY-MM-DD) and starts the times and the IDs over.
func Set(day string) error {
	t, err := time.Parse("2006-01-02", day)
	if err != nil {
		return err
	}
	mu.Lock()
	defer mu.Unlock()
	fixed, base, ticks, state = true, t.Add(12*time.Hour), 0, 0
	return nil
}

// Restart starts the times and the IDs of a fixed clock over, with the IDs in the sequence of seed.
// It does nothing to the real clock.
func Restart(seed uint64) {
	mu.Lock()
	defer mu.Unlock()
	ticks, state = 0, seed
}

// Fixed reports whether the clock is fixed.
func Fixed() bool {
	mu.Lock()
	defer mu.Unlock()
	return fixed
}

// Now is time.Now, or the fixed clock's time, which each call moves a millisecond ahead.
func Now() time.Time {
	mu.Lock()
	defer mu.Unlock()
	if !fixed {
		return time.Now()
	}
	t := base.Add(time.Duration(ticks) * time.Millisecond)
	ticks++
	return t
}

// Read is Now without moving the fixed clock ahead. What only reads the time, such as today's date
// or the seed of a Forecast, uses it, so that a Forecast running in the background doesn't change the
// times of what is saved meanwhile.
func Read() time.Time {
	mu.Lock()
	defer mu.Unlock()
	if !fixed {
		return time.Now()
	}
	return base.Add(time.Duration(ticks) * time.Millisecond)
}

// Since is time.Since by this clock.
func Since(t time.Time) time.Duration {
	return Now().Sub(t)
}

// Sleep is time.Sleep, or moves the fixed clock d ahead without waiting.
func Sleep(d time.Duration) {
	mu.Lock()
	if !fixed {
		mu.Unlock()
		time.Sleep(d)
		return
	}
	ticks += int64(d / time.Millisecond)
	mu.Unlock()
}

// Intn is the next number below n of the fixed clock's ID sequence (splitmix64).
func Intn(n int) int {
	mu.Lock()
	defer mu.Unlock()
	state += 0x9e3779b97f4a7c15
	z := state
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	z ^= z >> 31
	return int(z % uint64(n))
}
