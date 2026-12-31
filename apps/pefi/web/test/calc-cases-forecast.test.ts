// What a forecast's chart needs that the recorded cases have no numbers for:
// series by Account Type and in total, bounds, the Dashboard Forecast's
// parameters, and the one function a Web Worker runs, on plain data. From
// pefigo's chart.go and dashboard_forecast.go.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import type { ForecastResult } from "../src/calc/engine/types.ts";
import * as plans from "../src/calc/plans/index.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { ownerBook, ownerGiven, ownerPlainGiven } from "./calc-cases-owner.ts";
import { ECONOMY, bookOf, casesOf, givenOf } from "./calc-cases-read.ts";
import { file, row } from "./made.ts";

function finished(prepared: plans.Prepared): ForecastResult {
  const run = plans.runOf(prepared);
  while (!run.done) run.step();
  return run.result();
}

test("by Account Type and in total, a forecast's series add up their accounts', for every made-up household without uncertain values", (t) => {
  let households = 0;
  let points = 0;
  for (const name of ["generated-1.jsonl", "generated-2.jsonl"]) {
    for (const c of casesOf(name)) {
      if (c.expect["forecast_start"] === null || c.expect["forecast_error"] !== undefined) continue;
      const book = bookOf(c);
      const h = plans.household(book, givenOf(c, book));
      const params = { duration: 400, interval: "*-*-01", samples: 4, mode: "redraw" } as const;
      const byAccount = plans.prepareForecast(h, { ...params, groupBy: "none" });
      const accounts = new Map(finished(byAccount).series.map((s) => [s.id, s.mean]));
      const types = new Set(book.accountType.map((type) => type.id));
      for (const groupBy of ["type", "total"] as const) {
        const prepared = plans.prepareForecast(h, { ...params, groupBy });
        const result = finished(prepared);
        // Every account is in one series: its Account Type's, Uncategorized's under "", or the total.
        assert.deepEqual(prepared.setup.series.flatMap((s) => s.accountIds).sort(), [...accounts.keys()].sort(), c.name);
        if (groupBy === "total") assert.deepEqual(prepared.setup.series.map((s) => s.id), [plans.TOTAL], c.name);
        else {
          for (const s of prepared.setup.series) assert.ok(s.id === "" ? s.name === "Uncategorized" : types.has(s.id), `${c.name}: ${s.id}`);
          for (const s of prepared.setup.series) for (const id of s.accountIds) assert.equal(book.account.find((a) => a.id === id)!.accountType ?? "", s.id, c.name);
          // Uncategorized is last, as on pefigo's chart.
          assert.equal(prepared.setup.series.findIndex((s) => s.id === ""), prepared.setup.series.some((s) => s.id === "") ? prepared.setup.series.length - 1 : -1, c.name);
        }
        result.series.forEach((series, i) => {
          const members = prepared.setup.series[i]!.accountIds.map((id) => accounts.get(id)!);
          series.mean.forEach((got, j) => {
            const want = members.reduce((sum, mean) => sum + mean[j]!, 0);
            // The same sum in another order: within the last digits of its largest part.
            const size = members.reduce((most, mean) => Math.max(most, Math.abs(mean[j]!)), 0);
            assert.ok(Math.abs(got - want) <= 1e-9 * size, `${c.name}: ${series.id} on ${dateOf(result.days[j]!)}: ${got}, want ${want}`);
            points++;
          });
        });
      }
      households++;
    }
  }
  assert.ok(households >= 30, `${households} households`);
  t.diagnostic(`forecasts by Account Type and in total: ${households} households, ${points} points`);
});

test("a forecast's bounds: around the mean where something varies, and the mean itself where nothing does", () => {
  const h = plans.household(ownerBook(), ownerGiven());
  const prepared = plans.prepareForecast(h, { duration: 200, interval: "*-*-01", groupBy: "none", samples: 512, seed: 3 });
  // Without quantiles asked for: the bounds of the middle 80 %.
  assert.deepEqual(prepared.quantiles, plans.bounds(0.8));
  // As pefigo works them out: (1 - 0.8) / 2 is a hair under a tenth.
  assert.deepEqual(plans.bounds(0.8), [0.09999999999999998, 0.9]);
  assert.deepEqual(plans.bounds(0.5), [0.25, 0.75]);
  const result = finished(prepared);
  let varying = 0;
  result.series.forEach((s, i) => {
    const [lower, upper] = [s.quantiles[0]!, s.quantiles[1]!];
    const last = lower.length - 1;
    assert.ok(lower[last]! <= upper[last]!, s.id);
    if (lower[last]! < upper[last]!) {
      varying++;
      assert.ok(lower[last]! < s.mean[last]! + Math.abs(s.mean[last]!) && s.mean[last]! - Math.abs(s.mean[last]!) < upper[last]!, s.id);
    } else assert.ok(Math.abs(lower[last]! - s.mean[last]!) <= 1e-12 * Math.abs(s.mean[last]!), `${s.id}: ${lower[last]} and ${s.mean[last]}`); // The mean is 512 of the same number added up.
    // What was recorded before the forecast has the bounds too: a balance recorded as one number is its own.
    for (const p of prepared.setup.series[i]!.history) {
      assert.equal(p.quantiles.length, 2);
      assert.ok(p.quantiles[0]! <= p.balance && p.balance <= p.quantiles[1]!, `${s.id} on ${p.date}`);
    }
  });
  // The funds grow with a volatility, and what is moved from them varies with them.
  assert.ok(varying >= 5 && varying < result.series.length, `${varying} of ${result.series.length} series vary`);
  // An uncertain balance's bounds are those of its distribution: uniform(a, b) has a tenth of its width below its 10 %.
  const uncertain = prepared.setup.series.flatMap((s) => s.history).filter((p) => p.quantiles[0]! < p.quantiles[1]!);
  assert.ok(uncertain.length > 0);
  for (const p of uncertain) {
    assert.ok(Math.abs(p.quantiles[0]! - (p.balance - 400)) < 1e-6 && Math.abs(p.quantiles[1]! - (p.balance + 400)) < 1e-6, `${p.date}: ${p.quantiles}`);
  }
  // Without bounds, as the Dashboard Forecast: none in the history, none in the result.
  const plain = plans.prepareForecast(h, { duration: 60, quantiles: [], samples: 8 });
  assert.deepEqual(finished(plain).series[0]!.quantiles, []);
  assert.deepEqual(plain.setup.series[0]!.history[0]!.quantiles, []);
});

test("the Dashboard Forecast runs through the last Special Date with the stored Forecast Settings, by Account Type and without bounds", () => {
  const book = ownerBook();
  const h = plans.household(book, ownerGiven());
  assert.deepEqual(plans.dashboardForecastParams(h), { through: "2045-01-01", samples: 2000, quantiles: [], interval: "*-01-01", groupBy: "type" });
  const prepared = plans.prepareForecast(h, { ...plans.dashboardForecastParams(h), samples: 4 });
  // Through the last Special Date: the chart ends the day after it, and a year's first day is reported up to it.
  assert.equal(prepared.setup.start, "2026-12-03");
  assert.equal(prepared.setup.max, "2045-01-02");
  const result = finished(prepared);
  assert.equal(dateOf(result.days[0]!), "2027-01-01");
  assert.equal(dateOf(result.days.at(-1)!), "2045-01-01");
  // What the chart starts from: every Account Type with its Balance History, and the lines of today, the Special Dates and the planned Events.
  const before = plans.dashboardForecast(h);
  assert.deepEqual(
    before.series.map((s) => s.name),
    ["Checking", "Funds", "Loans", "Pension", "Savings"],
  );
  assert.deepEqual(before.series.map((s) => s.id), prepared.setup.series.map((s) => s.id));
  for (const [i, s] of before.series.entries()) assert.deepEqual(s.history, prepared.setup.series[i]!.history.map((p) => ({ date: p.date, balance: p.balance })));
  assert.deepEqual(before.marklines, prepared.setup.marklines);
  assert.deepEqual(
    before.marklines.map((m) => m.name),
    ["New job", "Today", "New car", "Move", "A child", "The loan is paid", "A summer house", "Retirement"],
  );
  // Without a Special Date there is no Dashboard Forecast.
  const none = plans.household({ ...book, specialDate: [] }, ownerGiven());
  assert.equal(plans.dashboardForecastParams(none), undefined);
  // Settings it can't run with fail, as when pefigo reads them.
  const few = plans.household({ ...book, economy: { ...book.economy, forecastSamples: 5 } }, ownerGiven());
  assert.throws(() => plans.dashboardForecastParams(few), /samples 5/);
});

test("an Event placed at another date, or left out, moves what the forecast shows of it", () => {
  const book = ownerBook();
  const h = plans.household(book, ownerGiven());
  const car = book.event.find((e) => e.name === "New car")!.id;
  const off = book.event.find((e) => e.name === "A year off")!.id;
  const lines = (events?: plans.EventDates) => plans.prepareForecast(h, { events, samples: 4 }).setup.marklines.filter((m) => m.bottom).map((m) => `${m.name} ${m.date}`);
  assert.deepEqual(lines(), ["New job 2026-03-06", "New car 2027-07-19", "Move 2028-02-24", "A child 2028-11-30", "A summer house 2031-02-08"]);
  // Moved, left out, and an unplanned one placed.
  assert.deepEqual(lines({ [car]: "2029-01-01" }), ["New job 2026-03-06", "Move 2028-02-24", "A child 2028-11-30", "New car 2029-01-01", "A summer house 2031-02-08"]);
  assert.deepEqual(lines({ [car]: null }), ["New job 2026-03-06", "Move 2028-02-24", "A child 2028-11-30", "A summer house 2031-02-08"]);
  assert.deepEqual(lines({ [off]: "2027-01-01" }), ["New job 2026-03-06", "A year off 2027-01-01", "New car 2027-07-19", "Move 2028-02-24", "A child 2028-11-30", "A summer house 2031-02-08"]);
  // An unplanned Event's account is in the forecast only when the Event is placed.
  const accounts = (events?: plans.EventDates) => plans.prepareForecast(h, { events, groupBy: "none", samples: 4 }).input.accounts.length;
  assert.equal(accounts(), 24);
  assert.equal(accounts({ [off]: "2027-01-01" }), 25);
  // The one payment for the car is 14 days after the Event, wherever that is.
  const once = (events?: plans.EventDates) => plans.prepareForecast(h, { events, samples: 4 }).input.transfers.find((transfer) => /^\d{4}-\d{2}-\d{2}$/.test(transfer.recurrence))?.recurrence;
  assert.equal(once(), dateOf(dayOf("2027-07-19") + 14));
  assert.equal(once({ [car]: "2029-01-01" }), "2029-01-15");
});

test("a forecast starts from plain data, as a Web Worker gets it, and is stepped to the same numbers", () => {
  const book = ownerBook();
  const params: plans.ForecastParams = { duration: 500, interval: "*-*-01", groupBy: "type", samples: 600, seed: 11 };
  const direct = finished(plans.prepareForecast(plans.household(book, ownerGiven()), params));
  // Everything a job has can be posted: it survives a structured clone.
  const job: plans.ForecastJob = structuredClone({ book, given: ownerPlainGiven(), params });
  const started = plans.startForecast(job);
  assert.deepEqual(started.missing, []);
  assert.deepEqual(structuredClone(started.setup), started.setup);
  assert.equal(started.setup.start, "2026-12-03");
  // In small steps, with a result to show after each chunk of futures.
  let steps = 0;
  let shown = 0;
  while (!started.run.done) {
    if (started.run.step(20_000)) {
      shown++;
      assert.equal(started.run.result().days.length, direct.days.length);
    }
    steps++;
  }
  assert.ok(steps > shown && shown === 3, `${steps} steps, ${shown} results`);
  const result = started.run.result();
  assert.deepEqual(result.days, direct.days);
  result.series.forEach((s, i) => {
    assert.deepEqual(s.mean, direct.series[i]!.mean, s.id);
    assert.deepEqual(s.quantiles, direct.series[i]!.quantiles, s.id);
  });
  // What isn't on the device is told, and the forecast fails as pefigo's does without a tax table for either year.
  const without = structuredClone({ book, given: { ...ownerPlainGiven(), tax: { rates: {}, tables: {} } }, params });
  assert.throws(() => plans.startForecast(without), /loading the Forecast: .*isn't on this device yet/s);
  const given = plans.givenOf(without.given);
  assert.notEqual(plans.forecastError(plans.household(book, given)), null);
  assert.ok(given.tax.missing.length > 0);
});

test("without a recorded balance, or ending before it starts, a forecast has no days and is done after a step", () => {
  const empty = bookOfExport(convert(file({ account: [row.account("acc-checking-01")] }), ECONOMY));
  const started = plans.startForecast({ book: empty, given: { today: dayOf("2026-12-31"), tax: { rates: {}, tables: {} }, rates: {} } });
  assert.equal(started.setup.start, null);
  // The chart then ends on its last line, which is today's.
  assert.equal(started.setup.max, "2026-12-31");
  assert.deepEqual(started.setup.marklines, [{ date: "2026-12-31", color: "", name: "Today", bottom: false }]);
  started.run.step();
  assert.ok(started.run.done);
  assert.equal(started.run.result().days.length, 0);
  // Through a day on or before the Forecast Start: the chart ends on the Forecast Start.
  const h = plans.household(ownerBook(), ownerGiven());
  const before = plans.prepareForecast(h, { through: "2026-06-01" });
  assert.equal(before.setup.max, "2026-12-03");
  const run = plans.runOf(before);
  run.step();
  assert.ok(run.done);
  assert.equal(run.result().days.length, 0);
  // What can't be a forecast fails before anything runs.
  assert.throws(() => plans.prepareForecast(h, { interval: "every day" }), /forecast interval/);
  assert.throws(() => plans.prepareForecast(h, { groupBy: "owner" as plans.GroupBy }), /group by/);
});
