import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { type FixedGrowth, activeOn, appliesOn, byStart, fixedGrowthOfDay, growthOfDay, logNormalGrowthOfDay } from "../src/calc/growth.ts";
import * as u from "../src/calc/uncertain.ts";

interface Section<T> {
  about: string;
  vectors: T[];
}

const vectors = JSON.parse(readFileSync(new URL("../../testdata/reference/vectors/growth.json", import.meta.url), "utf8")) as {
  fixed_daily: Section<[number, number, number]>;
  fixed_compounded: Section<{ balance: number; annual_rate: number; days: number[]; balances: number[] }>;
  lognormal_without_volatility: Section<{ balance: number; annual_rate: number; growth: number; mean_of_100: number; mean_of_137: number }>;
  combined: Section<{ models: [string, string | null][]; days: string[]; active: number[] }>;
  applies_on: Section<{ start: string; end: string | null; day: string; applies: boolean }>;
};

const config = u.goConfig(0, 100);

function fixedGrowth(balance: number, rate: number): number {
  const growth = fixedGrowthOfDay(config, u.fixed(rate), u.fixed(balance));
  assert.equal(growth.kind, "fixed");
  return u.mean(growth);
}

test("a day's fixed growth is pefigo's, to the last bit", () => {
  for (const [balance, rate, growth] of vectors.fixed_daily.vectors) {
    assert.equal(fixedGrowth(balance, rate), growth, `${balance} at ${rate}`);
  }
});

test("fixed growth compounds day by day as pefigo's", () => {
  for (const v of vectors.fixed_compounded.vectors) {
    let balance = v.balance;
    const got: number[] = [];
    for (let day = 1; got.length < v.days.length; day++) {
      balance += fixedGrowth(balance, v.annual_rate);
      if (day === v.days[got.length]) got.push(balance);
    }
    assert.deepEqual(got, v.balances, `${v.balance} at ${v.annual_rate}`);
  }
});

test("lognormal growth without volatility is as many equal samples as the forecast has", () => {
  for (const v of vectors.lognormal_without_volatility.vectors) {
    const what = `${v.balance} at ${v.annual_rate}`;
    for (const [samples, mean] of [
      [100, v.mean_of_100],
      [137, v.mean_of_137],
    ] as const) {
      // As pefigo has it, every sample kept, and as the forecast keeps it: one number and how many.
      for (const cfg of [u.goConfig(0, samples), u.redraw(config.random, samples)]) {
        const growth = logNormalGrowthOfDay(cfg, u.fixed(v.annual_rate), u.fixed(0), u.fixed(v.balance));
        if (growth.kind === "empirical") {
          assert.equal(growth.samples.length, samples, what);
          assert.ok(growth.samples.every((s) => s === v.growth), what);
        } else {
          assert.deepEqual(growth, { kind: "repeated", value: v.growth, count: samples }, what);
        }
        assert.equal(u.mean(growth), mean, what);
      }
    }
    // A volatility that isn't valid counts as 0.
    assert.deepEqual(logNormalGrowthOfDay(u.redraw(config.random, 5), u.fixed(v.annual_rate), undefined, u.fixed(v.balance)), { kind: "repeated", value: v.growth, count: 5 });
  }
});

test("of several growth models the one that starts last applies, and of two with one start the one given last", () => {
  const fixedGrowthOf = (rate: number) => fixedGrowth(1000, rate);
  for (const v of vectors.combined.vectors) {
    const models: FixedGrowth[] = v.models.map(([start, end], i) => ({ kind: "fixed", start: dayOf(start), end: end === null ? null : dayOf(end), annualRate: u.fixed(0.01 * (i + 1)) }));
    const sorted = byStart(models);
    const active = v.days.map((d) => {
      const model = activeOn(sorted, dayOf(d));
      const growth = u.mean(growthOfDay(config, sorted, dayOf(d), u.fixed(1000)));
      if (model === undefined) {
        assert.equal(growth, 0);
        return -1;
      }
      assert.equal(growth, fixedGrowthOf(0.01 * (models.indexOf(model) + 1)));
      return models.indexOf(model);
    });
    assert.deepEqual(active, v.active, JSON.stringify(v.models));
  }
});

test("a period applies from its start up to, but not on, its end", () => {
  for (const v of vectors.applies_on.vectors) {
    assert.equal(appliesOn(dayOf(v.start), v.end === null ? null : dayOf(v.end), dayOf(v.day)), v.applies, JSON.stringify(v));
  }
});

// pkg/finance/end_date_test.go

test("TestGrowthModelAppliesFromItsStartDateUpToButNotOnItsEndDate", () => {
  const start = dayOf("2000-02-01");
  const end = dayOf("2000-04-01");
  for (const [day, want] of [
    ["2000-01-31", false],
    ["2000-02-01", true],
    ["2000-03-31", true],
    ["2000-04-01", false],
  ] as const) {
    assert.equal(appliesOn(start, end, dayOf(day)), want, day);
  }
});

test("TestGrowthModelsApplyTheLatestStartingModelThatAppliesOnTheDay", () => {
  const cfg = u.goConfig(1, 1);
  const feb = dayOf("2000-02-01");
  const day = dayOf("2000-06-01");
  const fixed = (start: string, end: number | null, rate: number): FixedGrowth => ({ kind: "fixed", start: dayOf(start), end, annualRate: u.fixed(rate) });
  const balance = u.fixed(1_000_000);
  const want = u.mean(growthOfDay(cfg, byStart([fixed("2000-02-01", null, 0.1)]), day, balance));
  for (const [name, models] of Object.entries({
    "after an ended model": [fixed("2000-01-01", feb, 0.03), fixed("2000-02-01", null, 0.1)],
    "over an earlier model": [fixed("2000-01-01", null, 0.03), fixed("2000-02-01", null, 0.1)],
    "given in reverse order": [fixed("2000-02-01", null, 0.1), fixed("2000-01-01", null, 0.03)],
  })) {
    assert.equal(u.mean(growthOfDay(cfg, byStart(models), day, balance)), want, name);
  }
});
