// What the Overview gives its chart: how far it looks at each range, which
// of nineteen Special Dates and seven Events it marks on a phone and in a
// wide window, the paint of the series, and what it asks of the forecast.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { dashboardForecast, givenOf, household } from "../src/calc/plans/index.ts";
import { PHONE, WIDE, datesShown, markersDrawn } from "../src/forecast/dates.ts";
import type { Points } from "../src/forecast/job.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { BAND, RANGES, lastDay, overviewForecast, rangeIn, typePaint, worthBand, worthSeries } from "../src/screens/overview/chart.ts";
import { ringArcs } from "../src/ui/charts/ring.ts";
import { paintOf } from "../src/ui/fields/plain.ts";
import { ownerPlainGiven, ownerTables } from "./calc-cases-owner.ts";
import { ECONOMY } from "./calc-cases-read.ts";
import { type Tables, file, row } from "./made.ts";

const SPECIAL = ["2027-08-16", "2028-03-01", "2028-11-30", "2029-08-20", "2030-06-01", "2031-04-12", "2032-01-01", "2033-06-15", "2034-01-01", "2035-06-15", "2037-06-10", "2039-06-10", "2041-04-12", "2043-01-01", "2045-01-01", "2047-06-01", "2049-01-01", "2051-04-12", "2056-04-12"];

/** The household of the owner's size, with its seven Events, and nineteen Special Dates S1 to S19. It is 31 December 2026. */
function made(more: Tables = {}) {
  const tables = { ...ownerTables(), special_date: SPECIAL.map((date, i) => row.specialDate(`day${String(i).padStart(2, "0")}`, date, { name: `S${i + 1}`, color: i === 0 ? "#2f6fd0" : null })), ...more };
  const book = bookOfExport(convert(file(tables), ECONOMY));
  return { book, h: household(book, givenOf(ownerPlainGiven())) };
}

const { book, h } = made();
const dashboard = dashboardForecast(h);
const today = h.today;
const first = Math.min(...dashboard.series.flatMap((s) => (s.history[0] ? [dayOf(s.history[0].date)] : [])));
const end = dayOf("2056-04-12");

test("the range is in the address, and ten years without one, as in pefigo", () => {
  assert.equal(rangeIn("").id, "10");
  assert.equal(rangeIn("?range=20").years, 20);
  assert.equal(rangeIn("?range=30").years, 30);
  assert.equal(rangeIn("?range=max").years, undefined);
  assert.equal(rangeIn("?range=5").id, "10");
  assert.deepEqual(RANGES.map((r) => r.name), ["10 y", "20 y", "30 y", "All"]);
});

test("the chart ends so many years from today, and not after the forecast does", () => {
  const until = (id: string, last: string | undefined) => {
    const to = lastDay(rangeIn(`?range=${id}`), today, last === undefined ? undefined : dayOf(last));
    return to === undefined ? undefined : dateOf(to);
  };
  assert.equal(until("10", "2056-04-12"), "2036-12-31");
  assert.equal(until("20", "2056-04-12"), "2046-12-31");
  // The forecast ends before thirty years have passed.
  assert.equal(until("30", "2056-04-12"), "2056-04-12");
  assert.equal(until("max", "2056-04-12"), "2056-04-12");
  assert.equal(until("10", "2030-06-01"), "2030-06-01");
  // Without a forecast the chart ends where the history does.
  assert.equal(until("10", undefined), undefined);
  assert.equal(until("max", undefined), undefined);
});

/** The names that the chart is given, in the order it names them in, and the Events with a v. */
function marked(range: string, room: typeof PHONE): { all: number; names: string[] } {
  const to = lastDay(rangeIn(`?range=${range}`), today, end)!;
  const dates = datesShown(book, dashboard.marklines, today, first, to, room);
  return { all: dates.length, names: markersDrawn(dates, today).map((m) => (m.row === "bottom" ? `${m.name} v` : m.name)) };
}

test("on a phone the chart marks at most four Special Dates and three Events, spread over its time", () => {
  // Ten years ahead: 10 Special Dates and 5 Events are in view. The lines are at least two years apart.
  assert.deepEqual(marked("10", PHONE), { all: 15, names: ["New car v", "S1", "S5", "A summer house v", "S8"] });
  // Twenty: the near ones first, and four years apart.
  assert.deepEqual(marked("20", PHONE), { all: 20, names: ["New car v", "S1", "S6", "S10", "S12"] });
  // Thirty years and all of it end with the forecast, at the last Special Date, which is always marked.
  assert.deepEqual(marked("30", PHONE), { all: 24, names: ["New car v", "S1", "S8", "S12", "S19"] });
  assert.deepEqual(marked("max", PHONE), marked("30", PHONE));
});

test("a wide window has room for ten Special Dates and six Events", () => {
  assert.deepEqual(marked("10", WIDE), { all: 15, names: ["New car v", "S1", "S3", "S5", "A summer house v", "S6", "S8", "S10"] });
  assert.deepEqual(marked("max", WIDE), { all: 24, names: ["New car v", "S1", "S4", "A summer house v", "S7", "S9", "S11", "S12", "S13", "S15", "S16", "S19"] });
});

test("every date in view is in the list, in the order of the days, whether the chart marks it or not", () => {
  const dates = datesShown(book, dashboard.marklines, today, first, lastDay(rangeIn(""), today, end)!, PHONE);
  assert.deepEqual(dates.map((d) => d.day), dates.map((d) => d.day).sort((a, b) => a - b));
  assert.equal(dates.filter((d) => !d.event).length, 10);
  // The planned Events: the two that aren't planned are in no number, and so not in the chart.
  assert.deepEqual(dates.filter((d) => d.event).map((d) => d.name), ["New job", "New car", "Move", "A child", "A summer house"]);
  assert.ok(dates.every((d) => d.name !== "Today"));
  // A Special Date has the color it has everywhere, also when none was chosen for it.
  const [s1, s2] = [dates.find((d) => d.name === "S1")!, dates.find((d) => d.name === "S2")!];
  assert.equal(s1.color, "#2f6fd0");
  assert.equal(s2.color, paintOf(book.specialDate, book.specialDate.find((s) => s.name === "S2")!).color);
  // Dates that a screen is about come before all others.
  const asked = datesShown(book, dashboard.marklines, today, first, end, PHONE, [{ date: "2028-11-30", name: "S3" }]);
  assert.deepEqual(asked.filter((d) => d.drawn && !d.event).map((d) => d.name), ["S3", "S8", "S12", "S19"]);
});

test("the series have the paint that the ring gives their Account Type", () => {
  const series = worthSeries(book, dashboard, undefined);
  assert.deepEqual(series.map((s) => s.name), dashboard.series.map((s) => s.name));
  for (const s of series) {
    const type = book.accountType.find((t) => t.id === s.id)!;
    assert.deepEqual(s.paint, paintOf(book.accountType, type));
    assert.deepEqual(s.paint, typePaint(book, type.id));
    assert.ok(s.history.length > 0 && s.forecast === undefined);
  }
  // The ring takes the paint it is given.
  const { arcs } = ringArcs(series.map((s) => ({ id: s.id, name: s.name, value: 100, paint: s.paint! })));
  assert.deepEqual(arcs.map((a) => a.paint), series.map((s) => s.paint));
});

test("the forecast continues each series, and the band is the one of their sum", () => {
  const ids = dashboard.series.map((s) => s.id);
  const days = [dayOf("2027-01-01"), dayOf("2028-01-01"), dayOf("2029-01-01")];
  const line = (id: string, at: number) => ({ id, mean: Float64Array.from([at, at + 1, at + 2]), quantiles: [] });
  const points: Points = { days, series: ids.map((id, i) => line(id, i * 10)), sum: { id: "sum of all", mean: Float64Array.from([100, 110, 120]), quantiles: [Float64Array.from([90, 95, 100]), Float64Array.from([110, 125, 140])] }, reported: 3, samples: 256, of: 2000, done: false };
  const series = worthSeries(book, dashboard, points);
  assert.deepEqual(series[1]!.forecast, [{ day: days[0], value: 10 }, { day: days[1], value: 11 }, { day: days[2], value: 12 }]);
  assert.deepEqual(worthBand(points), [{ day: days[0], value: 100, lo: 90, hi: 110 }, { day: days[1], value: 110, lo: 95, hi: 125 }, { day: days[2], value: 120, lo: 100, hi: 140 }]);
  assert.equal(worthBand(undefined), undefined);
  assert.equal(worthBand({ ...points, sum: undefined }), undefined);
});

test("the Overview asks for pefigo's Dashboard Forecast, and the band of the Net Worth with it", () => {
  assert.deepEqual(overviewForecast(h), { asked: { params: { through: "2056-04-12", samples: 2000, quantiles: [], interval: "*-01-01", groupBy: "type" }, band: BAND }, through: "2056-04-12" });
  assert.equal(BAND, 0.8);
});

test("a forecast that can't be asked for says why, and where to put it right", () => {
  const none = overviewForecast(made({ special_date: [] }).h);
  assert.ok(none && "problem" in none);
  assert.match(none.problem.text, /runs to your last Special Date, and there is none yet/);
  assert.deepEqual(none.problem.link, { href: "/more/special-dates", text: "Add a Special Date" });

  const early = overviewForecast(made({ special_date: [row.specialDate("day00", "2025-06-01", { name: "Long ago" })] }).h);
  assert.ok(early && "problem" in early);
  assert.match(early.problem.text, /Long ago on 1\sJun\s2025 isn’t after the latest balances/);

  const settings = overviewForecast(made({ app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_snapshot_interval", "every month")] }).h);
  assert.ok(settings && "problem" in settings);
  assert.match(settings.problem.text, /^The forecast can’t be worked out with the stored Forecast Settings: /);
  assert.deepEqual(settings.problem.link, { href: "/more/forecast", text: "Forecast settings" });

  // Without a balance there is nothing to forecast, and the screen says that in the chart's place.
  assert.equal(overviewForecast(made({ account_snapshot: [], investment_round: [], share_change: [], startup_share_account: [] }).h), undefined);
});
