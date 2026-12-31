import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Day, dayOf, parts } from "../src/calc/day.ts";
import { type IskParams, IskTax, iskParamsOn } from "../src/calc/isk.ts";
import * as u from "../src/calc/uncertain.ts";
import { PEFIGO } from "../src/calc/ways.ts";

const vectors = JSON.parse(readFileSync(new URL("../../testdata/reference/vectors/isk_tax.json", import.meta.url), "utf8")) as {
  scenarios: {
    vectors: { name: string; params: { from: string; schablon_ranta: number; fribelopp: number }[]; days: [string, number, number, number, number][] }[];
  };
};

/** The mean as pefigo's tests take it: of no value it is 0. */
const meanOf = (v: u.Value | undefined) => (v === undefined ? 0 : u.mean(v));

test("the tax on an ISK is pefigo's, day by day over years", () => {
  for (const scenario of vectors.scenarios.vectors) {
    const config = u.goConfig(0, 100);
    const tax = new IskTax(iskParamsOn(scenario.params.map((p) => ({ from: dayOf(p.from), schablonRanta: p.schablon_ranta, fribelopp: p.fribelopp }))), PEFIGO);
    let taxed = 0;
    for (const [day, balance, deposits, sample, mean] of scenario.days) {
      const got = tax.apply(config, dayOf(day), u.fixed(balance), u.fixed(deposits));
      assert.equal(got === undefined ? 0 : config.sample(got), sample, `${scenario.name} on ${day}`);
      assert.equal(meanOf(got), mean, `${scenario.name} on ${day}`);
      if (got !== undefined) {
        taxed++;
        assert.equal(got.kind, "mapped");
        assert.equal(u.constant(got), sample);
      }
    }
    assert.ok(taxed > 0, scenario.name);
  }
});

// pkg/swe/isk_test.go

/** The tax over every day from start up to, but not on, end. */
function totalTax(start: string, end: string, paramsOn: (day: Day) => IskParams, balanceOn: (day: Day) => number, depositOn: (day: Day) => number = () => 0): number {
  const config = u.goConfig(1, 1);
  const isk = new IskTax(paramsOn, PEFIGO);
  let total = 0;
  for (let day = dayOf(start); day < dayOf(end); day++) {
    total += meanOf(isk.apply(config, day, u.fixed(balanceOn(day)), u.fixed(depositOn(day))));
  }
  return total;
}

const around = (got: number, expected: number) => assert.ok(got >= expected * 0.99 && got <= expected * 1.01, `${got}, expected ${expected}`);
const flat = () => ({ schablonRanta: 0.0125, fribelopp: 0 });

test("TestISKTax_FixedBalance", () => {
  around(totalTax("2000-01-01", "2001-01-02", flat, () => 1_000_000), 3750);
});

test("TestISKTax_MultiYear", () => {
  around(totalTax("2000-01-01", "2003-01-02", flat, () => 1_000_000), 11250);
});

test("TestISKTax_VaryingSchablonRanta", () => {
  const paramsOn = (day: Day) => ({ schablonRanta: parts(day).year <= 2000 ? 0.0125 : 0.02, fribelopp: 0 });
  around(totalTax("2000-01-01", "2002-01-02", paramsOn, () => 1_000_000), 9750);
});

test("TestISKTax_WithDeposits", () => {
  around(totalTax("2000-01-01", "2001-01-02", flat, () => 1_000_000, (day) => (parts(day).day === 15 ? 10_000 : 0)), 3862.5);
});

test("TestISKTax_QuarterlyAveraging", () => {
  const balanceOn = (day: Day) => {
    const month = parts(day).month;
    return month <= 3 ? 100_000 : month <= 6 ? 200_000 : month <= 9 ? 300_000 : 400_000;
  };
  around(totalTax("2000-01-01", "2001-01-02", flat, balanceOn), 937.5);
});

test("TestISKTax_Fribelopp", () => {
  around(totalTax("2000-01-01", "2001-01-02", () => ({ schablonRanta: 0.0125, fribelopp: 300 }), () => 1_000_000), 3748.875);
});

test("TestISKTax_FribeloppReducesToZero", () => {
  assert.equal(totalTax("2000-01-01", "2001-01-02", () => ({ schablonRanta: 0.0125, fribelopp: 500 }), () => 200), 0);
});
