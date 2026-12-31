// Forecasts as pefigo's engine ran them, replayed: testdata/reference/engine.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf } from "../src/calc/day.ts";
import { GoRand } from "../src/calc/engine/gorand.ts";
import { type RunSettings, runForecast } from "../src/calc/engine/run.ts";
import type { ForecastOptions, ForecastResult } from "../src/calc/engine/types.ts";
import { type Dumped, readDump } from "./calc-engine-dump.ts";

const ENGINE = new URL("../../testdata/reference/engine/", import.meta.url);
const fixed = readDump(new URL("fixed.jsonl", ENGINE));
const uncertain = readDump(new URL("uncertain.jsonl", ENGINE));

const where = (d: Dumped) => `${d.case}, ${d.forecast}`;

function sameDays(d: Dumped, result: ForecastResult): void {
  assert.deepEqual(result.days.map(dateOf), d.expect.days, where(d));
  assert.equal(result.reported, d.expect.days.length, where(d));
  assert.ok(result.done);
}

/** Every point of every forecast, compared by check. It answers how many points there were. */
function replay(options: (d: Dumped) => ForecastOptions, settings: (d: Dumped) => RunSettings, check: (got: number, want: number, what: string) => void): number {
  let points = 0;
  for (const d of fixed) {
    const result = runForecast(d.input, options(d), settings(d));
    sameDays(d, result);
    assert.deepEqual(
      result.series.map((s) => s.id),
      d.expect.accounts.map((a) => a.id),
      where(d),
    );
    d.expect.accounts.forEach((account, i) => {
      const mean = result.series[i]!.mean;
      account.balances.forEach((want, j) => check(mean[j]!, want, `${where(d)}, ${account.id} on ${d.expect.days[j]}`));
      points += account.balances.length;
    });
  }
  return points;
}

const exactly = (got: number, want: number, what: string) => assert.ok(Object.is(got, want), `${what}: got ${got}, want ${want}`);
// The recorder's own bound between runs with 100 and 137 samples: a mean's last digits depend on how many samples are added up.
const within = (got: number, want: number, what: string) => assert.ok(Object.is(got, want) || Math.abs(got - want) <= 1e-12 * Math.max(Math.abs(got), Math.abs(want)), `${what}: got ${got}, want ${want}`);

test("the dump is the one described: 100 fixed forecasts with 6,997 points, 14 uncertain ones", () => {
  assert.equal(fixed.length, 100);
  assert.equal(uncertain.length, 14);
});

const ways: [string, (d: Dumped) => ForecastOptions, (d: Dumped) => RunSettings][] = [
  ["following each future", (d) => ({ mode: "paths", samples: d.samples, seed: 1 }), () => ({})],
  ["following each future, in chunks of 32", (d) => ({ mode: "paths", samples: d.samples, seed: 1 }), () => ({ chunk: 32 })],
  ["redrawing as pefigo", (d) => ({ mode: "redraw", samples: d.samples, seed: 1 }), () => ({})],
  ["redrawing with pefigo's own random numbers", (d) => ({ mode: "redraw", samples: d.samples, seed: 0 }), () => ({ literal: true, random: () => new GoRand(0) })],
];

for (const [name, options, settings] of ways) {
  test(`fixed values give pefigo's points to the last digit, ${name}`, () => {
    assert.equal(replay(options, settings, exactly), 6997);
  });
}

test("with another number of samples the points are within 1e-12 of their size, as in pefigo", () => {
  for (const mode of ["paths", "redraw"] as const) {
    replay(
      () => ({ mode, samples: 137, seed: 1 }),
      () => ({}),
      within,
    );
    replay(
      () => ({ mode, samples: 1000, seed: 1 }),
      () => ({}),
      within,
    );
  }
});

test("redrawing with pefigo's own random numbers gives pefigo's uncertain forecasts to the last digit: means, bounds and totals", () => {
  let numbers = 0;
  for (const d of uncertain) {
    const ids = d.input.accounts.map((a) => a.id);
    const series = [...ids.map((id) => ({ id, accountIds: [id] })), { id: "total", accountIds: ids }];
    const result = runForecast(d.input, { mode: "redraw", samples: d.samples, seed: d.seed, series, quantiles: [0.1, 0.9] }, { literal: true, random: () => new GoRand(d.seed) });
    sameDays(d, result);
    d.expect.accounts.forEach((account, i) => {
      const got = result.series[i]!;
      assert.equal(got.id, account.id);
      const columns: [string, readonly number[], Float64Array][] = [
        ["mean", account.balances, got.mean],
        ["lower", account.lower!, got.quantiles[0]!],
        ["upper", account.upper!, got.quantiles[1]!],
      ];
      for (const [name, want, have] of columns) {
        want.forEach((w, j) => exactly(have[j]!, w, `${where(d)}, ${name} of ${account.id} on ${d.expect.days[j]}`));
        numbers += want.length;
      }
    });
  }
  assert.equal(numbers, 7533);
});
