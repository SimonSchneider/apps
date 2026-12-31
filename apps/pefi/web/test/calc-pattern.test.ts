import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { compile, matches, patternError, validPattern } from "../src/calc/pattern.ts";

interface Section<T> {
  about: string;
  vectors: T[];
}

const vectors = JSON.parse(readFileSync(new URL("../../testdata/reference/vectors/date_patterns.json", import.meta.url), "utf8")) as {
  matches: Section<{ pattern: string; matches?: string; count?: number; panic?: string }>;
  valid: Section<{ pattern: string; valid: boolean; error?: string }>;
};

test("a pattern matches the days goslu's Cron matches", () => {
  const first = dayOf("2023-12-25");
  const last = dayOf("2026-03-05");
  for (const v of vectors.matches.vectors) {
    if (v.panic !== undefined) {
      assert.throws(() => matches(v.pattern, first), { message: "Invalid cron format" }, v.pattern);
      continue;
    }
    const compiled = compile(v.pattern);
    let got = "";
    for (let day = first; day <= last; day++) {
      const m = compiled(day);
      assert.equal(matches(v.pattern, day), m, v.pattern);
      got += m ? "1" : "0";
    }
    assert.equal(got, v.matches, v.pattern);
    assert.equal(got.replaceAll("0", "").length, v.count, v.pattern);
  }
});

test("a pattern is accepted when pefigo accepts it", () => {
  for (const v of vectors.valid.vectors) {
    assert.equal(validPattern(v.pattern), v.valid, v.pattern);
    assert.equal(patternError("recurrence", v.pattern), v.error, v.pattern);
  }
});

// goslu's own cron_test.go
test("TestCron_Matches", () => {
  for (const [pattern, date, want] of [
    ["2023-01-01", "2023-01-01", true],
    ["2023-01-*", "2023-01-01", true],
    ["2023-*-*", "2023-01-01", true],
    ["*-01-01", "2023-01-01", true],
    ["*-*-*", "2023-01-01", true],
    ["2023-01-01", "2023-01-02", false],
    ["2023-01-*", "2023-01-02", true],
  ] as const) {
    assert.equal(matches(pattern, dayOf(date)), want, `${pattern} on ${date}`);
  }
});

test("a pattern on the 31st skips the shorter months, and one with a sign before n counts as n", () => {
  const year = (pattern: string) => {
    let n = 0;
    for (let day = dayOf("2026-01-01"); day <= dayOf("2026-12-31"); day++) if (matches(pattern, day)) n++;
    return n;
  };
  assert.equal(year("*-*-31"), 7);
  assert.equal(year("*-*-*/+7"), year("*-*-*/7"));
  // Go's year 10000 has five digits and still three parts.
  assert.equal(matches("10000-01-01", dayOf("9999-12-31") + 1), true);
});
