// A forecast as the charts draw it, and what the chart of time got for it:
// a series' own paint, other runs behind a line, amounts that start away
// from zero, and a stack that runs to the edge of a range.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { historyOf, isToday, lineColor, lineOf, pointsOf } from "../src/forecast/chart.ts";
import type { Points } from "../src/forecast/job.ts";
import { firstDay } from "../src/screens/future/forecast/series.ts";
import { paint } from "../src/ui/charts/colors.ts";
import { type TimeSeries, layoutTime, prepare } from "../src/ui/charts/time.ts";
import { ownerBook } from "./calc-cases-owner.ts";
import { setup } from "./forecast-fake.ts";

const d = dayOf;
const days = [d("2027-01-01"), d("2028-01-01"), d("2029-01-01"), d("2030-01-01")];
const points: Points = {
  days,
  series: [
    { id: "a", mean: Float64Array.from([10, 20, 30, 40]), quantiles: [Float64Array.from([5, 10, 15, 20]), Float64Array.from([10, 20, 30, 40]), Float64Array.from([15, 30, 45, 60])] },
    { id: "b", mean: Float64Array.from([1, 2, NaN, 4]), quantiles: [] },
  ],
  reported: 4,
  samples: 2000,
  of: 2000,
  done: true,
};

test("a line of a forecast is its mean, with a band between its first and its last quantile", () => {
  assert.deepEqual(pointsOf(points, lineOf(points, "a")!), [
    { day: days[0], value: 10, lo: 5, hi: 15 },
    { day: days[1], value: 20, lo: 10, hi: 30 },
    { day: days[2], value: 30, lo: 15, hi: 45 },
    { day: days[3], value: 40, lo: 20, hi: 60 },
  ]);
  // Without quantiles there is no band, and a day without a number is left out.
  assert.deepEqual(pointsOf(points, lineOf(points, "b")!), [{ day: days[0], value: 1 }, { day: days[1], value: 2 }, { day: days[3], value: 4 }]);
  assert.equal(lineOf(points, "c"), undefined);
  assert.equal(lineOf(undefined, "a"), undefined);
});

test("while pefigo's way of sampling runs, only the days that are worked out are drawn", () => {
  assert.deepEqual(pointsOf({ ...points, reported: 2, done: false }, lineOf(points, "a")!).map((p) => p.day), [days[0], days[1]]);
  assert.deepEqual(pointsOf({ ...points, reported: 0, done: false }, lineOf(points, "a")!), []);
});

test("the history and the date lines are the setup's, without pefigo's own line of today", () => {
  assert.deepEqual(historyOf(setup.series[0]!), [{ day: d("2026-12-01"), value: 100 }]);
  const lines = [
    { date: "2026-12-31", color: "", name: "Today", bottom: false },
    { date: "2030-06-01", color: "#336699", name: "Paid", bottom: false },
    { date: "2031-01-01", color: "#7c3aed", name: "Move", bottom: true },
  ];
  assert.equal(isToday(lines[0]!, "2026-12-31"), true);
  assert.equal(isToday(lines[1]!, "2030-06-01"), false);
  // A Special Date that isn't in the Book keeps pefigo's color, and an Event its violet.
  assert.deepEqual(lines.map((line) => lineColor(ownerBook(), line)), ["", "#336699", "#7c3aed"]);
});

test("the Forecast page shows as much history as the forecast is long, unless all of it is asked for", () => {
  const long = { ...setup, series: [{ ...setup.series[0]!, history: [{ date: "2020-01-01", balance: 1, quantiles: [] }, { date: "2026-12-01", balance: 100, quantiles: [] }] }] };
  assert.equal(firstDay(long, 365, false), d("2027-01-01") - 365);
  assert.equal(firstDay(long, 365, true), undefined);
  // A forecast that is longer than the history shows all of it.
  assert.equal(firstDay(long, 3650, false), undefined);
  assert.equal(firstDay(undefined, 365, false), undefined);
  assert.equal(firstDay({ ...long, start: null }, 365, false), undefined);
});

const history = [{ day: d("2025-12-31"), value: 100 }, { day: d("2026-12-31"), value: 120 }];
const forecast = [{ day: d("2027-12-31"), value: 140 }, { day: d("2028-12-31"), value: 160 }, { day: d("2030-12-31"), value: 200 }];
const size = { width: 326, height: 260 };

test("a series is drawn in the paint it is given, in place of the one of its place among the series", () => {
  const own = paint(3, "#336699");
  const [first, second] = prepare([{ id: "a", name: "A", history, paint: own }, { id: "b", name: "B", history }]);
  assert.deepEqual(first!.paint, own);
  assert.deepEqual(second!.paint, paint(1, undefined));
});

test("other runs of a line are drawn behind it, from where the forecast starts, and the chart has room for them", () => {
  const others = [forecast.map((p) => ({ ...p, value: p.value + 200 })), forecast.map((p) => ({ ...p, value: p.value - 50 }))];
  const series: TimeSeries[] = [{ id: "a", name: "A", history, forecast, others }];
  const layout = layoutTime({ series, mode: "lines", ...size });
  assert.equal(layout.lines.length, 1);
  assert.equal(layout.lines[0]!.others.length, 2);
  for (const path of layout.lines[0]!.others) assert.match(path, /^M[\d. -]+(L[\d. -]+){3}$/);
  // Each starts at the last recorded balance, as the line itself does.
  const start = `M${layout.x(d("2026-12-31")).toFixed(1)}`;
  assert.ok(layout.lines[0]!.others.every((path) => path.startsWith(start.slice(0, 4))));
  // 400 is the highest any run reaches.
  assert.ok(layout.y.invert(layout.plot.top) >= 400);
  assert.deepEqual(layoutTime({ series: [{ id: "a", name: "A", history, forecast }], mode: "lines", ...size }).lines[0]!.others, []);
});

test("a chart of lines starts at zero, unless it is asked to stay close to its amounts", () => {
  const series: TimeSeries[] = [{ id: "a", name: "A", history: history.map((p) => ({ ...p, value: p.value + 10_000 })), forecast: forecast.map((p) => ({ ...p, value: p.value + 10_000 })) }];
  const usual = layoutTime({ series, mode: "lines", ...size });
  assert.ok(usual.y.invert(usual.plot.bottom) <= 0);
  const close = layoutTime({ series, mode: "lines", close: true, ...size });
  const [low, high] = [close.y.invert(close.plot.bottom), close.y.invert(close.plot.top)];
  assert.ok(low > 9_900 && low <= 10_100, `${low}`);
  assert.ok(high >= 10_200 && high < 10_400, `${high}`);
  // Without anything to draw it is the usual chart.
  assert.ok(Number.isFinite(layoutTime({ series: [], mode: "lines", close: true, ...size }).y(0)));
});

test("a stack that goes on after the last day in view is drawn up to the edge", () => {
  const series: TimeSeries[] = [{ id: "a", name: "A", history, forecast }];
  const to = d("2029-12-31");
  const layout = layoutTime({ series, mode: "stacked", to, ...size });
  // The area's last point is at the right edge, between the points of 2028 and 2030.
  const xs = [...layout.areas[0]!.future.matchAll(/[ML]([\d.]+) /g)].map((m) => Number(m[1]));
  assert.ok(Math.abs(Math.max(...xs) - layout.plot.right) < 0.1, `${Math.max(...xs)} and ${layout.plot.right}`);
  // Where every series ends before it, the stack ends with them.
  const whole = layoutTime({ series, mode: "stacked", ...size });
  assert.equal(whole.to, d("2030-12-31"));
});
