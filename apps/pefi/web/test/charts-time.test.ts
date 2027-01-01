import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { type Marker, type TimeSeries, extent, layoutTime, prepare, readingAt, sumAt } from "../src/ui/charts/time.ts";

const d = dayOf;
const today = d("2026-12-31");

/** Two years of history at the end of each quarter, and four years of forecast. */
function series(id: string, start: number, perQuarter: number, color?: string): TimeSeries {
  const quarters = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31"];
  const history = quarters.map((q, i) => ({ day: d(q), value: start + perQuarter * i }));
  const last = history.at(-1)!.value;
  const forecast = [2027, 2028, 2029, 2030].map((y, i) => ({ day: d(`${y}-12-31`), value: last + perQuarter * 4 * (i + 1), lo: last + perQuarter * 2 * (i + 1), hi: last + perQuarter * 6 * (i + 1) }));
  return { id, name: id, color, history, forecast };
}

const savings = series("Savings", 100_000, 10_000);
const funds = series("Funds", 400_000, 25_000, "#388E3C");
const mortgage = series("Mortgage", -3_000_000, 15_000);
const all = [savings, funds, mortgage];
const total = savings.forecast!.map((p, i) => ({ day: p.day, value: 0, lo: -2_500_000 - i * 100_000, hi: -1_500_000 + i * 400_000 }));
const input = { series: all, mode: "stacked" as const, width: 326, height: 260, today };

test("a stack reaches from its liabilities to its assets, and zero is a tick", () => {
  const layout = layoutTime(input);
  const values = layout.yTicks.map((t) => Math.round(layout.y.invert(t.y)));
  assert.deepEqual(values, [-3_000_000, -2_000_000, -1_000_000, 0, 1_000_000]);
  assert.deepEqual(layout.yTicks.map((t) => t.label), ["\u22123\u00a0mkr", "\u22122\u00a0mkr", "\u22121\u00a0mkr", "0", "1\u00a0mkr"]);
  assert.equal(layout.yTicks.filter((t) => t.zero).length, 1);
  // Upwards is towards the top of the screen.
  assert.ok(layout.y(1_000_000) < layout.y(0) && layout.y(0) < layout.y(-1_000_000));
});

test("each series has an area before and after the forecast starts, and the sum is a line", () => {
  const layout = layoutTime(input);
  assert.deepEqual(layout.areas.map((a) => a.series.id), ["Savings", "Funds", "Mortgage"]);
  for (const a of layout.areas) {
    assert.match(a.past, /^M[\d. -]+(L[\d. -]+)+Z$/);
    assert.match(a.future, /^M[\d. -]+(L[\d. -]+)+Z$/);
  }
  assert.match(layout.net!.past, /^M/);
  assert.match(layout.net!.future, /^M/);
  assert.equal(layout.lines.length, 0);
  // The history ends and the forecast starts at the same place.
  const x = layout.x(today).toFixed(1).replace(/\.0$/, "");
  assert.ok(layout.net!.past.endsWith(`L${x} ${layout.y(sumAt(layout.drawn, today)).toFixed(1).replace(/\.0$/, "")}`), layout.net!.past);
  assert.ok(layout.net!.future.startsWith(`M${x} `));
});

test("the mortgage is drawn below zero and the savings above", () => {
  const layout = layoutTime(input);
  const ys = (path: string) => [...path.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map((m) => Number(m[2]));
  const zero = layout.y(0);
  assert.ok(ys(layout.areas[2]!.past).every((y) => y >= zero - 0.11));
  assert.ok(ys(layout.areas[0]!.past).every((y) => y <= zero + 0.11));
  // Funds are stacked on the savings: nothing of them is below the savings' top on the first day.
  const savingsTop = layout.y(100_000);
  assert.ok(Math.max(...ys(layout.areas[1]!.past).slice(0, 1)) <= savingsTop + 0.11);
});

test("the band of the sum is drawn only while every series is shown", () => {
  assert.equal(layoutTime(input).band, "");
  const banded = layoutTime({ ...input, total });
  assert.match(banded.band, /^M.*Z$/);
  assert.equal(layoutTime({ ...input, total, hidden: new Set(["Funds"]) }).band, "");
  // The band opens at the sum on the day the forecast starts.
  const x = banded.x(today).toFixed(1).replace(/\.0$/, "");
  assert.ok(banded.band.startsWith(`M${x} `), banded.band.slice(0, 30));
  // And it counts for how high the chart reaches.
  const high = layoutTime({ ...input, total: total.map((p) => ({ ...p, hi: 9_000_000 })) });
  const reach = high.y.invert(high.plot.top);
  assert.ok(reach >= 9_000_000 && reach < 9_500_000, `${reach}`);
  // Of a point after the last day that is shown, only what the band is on that day counts.
  const cut = layoutTime({ ...input, to: d("2028-06-30"), total: total.map((p, i) => ({ ...p, hi: i < 2 ? 2_000_000 : 50_000_000 })) });
  const early = cut.y.invert(cut.plot.top);
  assert.ok(early < 30_000_000, `${early}`);
});

test("the axis ends close to the values, and not a step of round numbers after them", () => {
  // 5.2 million up and 2.1 down: round numbers would make it 10 and 5, twice as much as there is.
  const at = (id: string, value: number): TimeSeries => ({ id, name: id, history: [{ day: d("2025-12-31"), value }, { day: today, value }] });
  for (const mode of ["stacked", "lines"] as const) {
    for (const height of [200, 260, 384]) {
      const layout = layoutTime({ ...input, height, mode, series: [at("House", 5_200_000), at("Loan", -2_100_000)] });
      const used = (layout.y(-2_100_000) - layout.y(5_200_000)) / (layout.plot.bottom - layout.plot.top);
      assert.ok(used > 0.9 && used <= 1, `${used} of ${height}, ${mode}`);
      assert.ok(layout.yTicks.length >= 3 && layout.yTicks.every((t) => t.y >= layout.plot.top && t.y <= layout.plot.bottom));
      assert.ok(layout.yTicks.some((t) => t.zero));
    }
  }
});

test("a hidden series is left out, and the others keep their colors", () => {
  const layout = layoutTime({ ...input, hidden: new Set(["Savings"]) });
  assert.deepEqual(layout.drawn.map((s) => [s.id, s.index, s.paint.color]), [["Funds", 1, "#388E3C"], ["Mortgage", 2, "var(--chart-3)"]]);
  assert.equal(layout.areas.length, 2);
  // Without the mortgage nothing is below zero.
  const assets = layoutTime({ ...input, hidden: new Set(["Mortgage"]) });
  assert.equal(Math.round(assets.y.invert(assets.yTicks[0]!.y)), 0);
});

test("as lines, each series has its own line and band, and how high it reaches follows the bands", () => {
  const layout = layoutTime({ ...input, mode: "lines" });
  assert.equal(layout.areas.length, 0);
  assert.equal(layout.net, undefined);
  assert.deepEqual(layout.lines.map((l) => l.series.id), ["Savings", "Funds", "Mortgage"]);
  for (const l of layout.lines) {
    assert.match(l.past, /^M/);
    assert.match(l.future, /^M/);
    assert.match(l.band, /Z$/);
  }
  // Funds end at 600 000 + 400 000 on average, and at 1 175 000 at the top of their band, which is inside the plot.
  assert.ok(layout.y(1_175_000) >= layout.plot.top && layout.y(1_175_000) < layout.y(1_000_000));
  const plain = layoutTime({ ...input, mode: "lines", series: all.map((s) => ({ ...s, forecast: undefined })) });
  assert.ok(plain.lines.every((l) => l.band === "" && l.future === ""));
});

test("the time shown is all there is, or what the screen asks for", () => {
  const drawn = prepare(all);
  assert.deepEqual(extent(drawn), [d("2025-03-31"), d("2030-12-31")]);
  assert.deepEqual(extent(drawn, d("2026-01-01"), d("2027-12-31")), [d("2026-01-01"), d("2027-12-31")]);
  assert.deepEqual(extent(prepare([{ id: "a", name: "a", history: [{ day: 100, value: 1 }] }])), [85, 115]);
  const layout = layoutTime({ ...input, from: d("2026-01-01"), to: d("2027-12-31") });
  assert.deepEqual([layout.days[0], layout.days.at(-1)], [d("2026-03-31"), d("2027-12-31")]);
});

const markers: Marker[] = [
  { day: d("2027-06-01"), name: "Car paid off", color: "#00897B" },
  { day: d("2027-08-01"), name: "A name that is rather long", color: "#1976D2" },
  { day: d("2027-09-01"), name: "Close by" },
  { day: d("2029-01-01"), name: "Later" },
  { day: d("2035-01-01"), name: "Outside" },
  { day: d("2028-03-01"), name: "Third child", row: "bottom" },
];

test("today and the dates in range are marked, today first", () => {
  const layout = layoutTime({ ...input, markers });
  assert.deepEqual(layout.markers.map((m) => m.name), ["Today", "Car paid off", "A name that is rather long", "Close by", "Third child", "Later"]);
  assert.equal(layout.markers[0]!.today, true);
  assert.equal(layout.markers.find((m) => m.name === "Third child")!.row, "bottom");
  for (const m of layout.markers) assert.equal(m.x, layout.x(m.day));
});

/** The names that are placed, as boxes. */
const boxes = (layout: ReturnType<typeof layoutTime>) => layout.markers.filter((m) => m.label).map((m) => ({ ...m.label!, row: m.row, name: m.name, at: m.x }));

test("names of dates never overlap, and no line runs through the name of another date", () => {
  for (const width of [326, 700, 1180]) {
    const layout = layoutTime({ ...input, markers, width });
    const all = boxes(layout);
    for (const a of all) {
      assert.ok(a.from >= 0 && a.to <= width, `${a.name} at ${width}`);
      for (const b of all) {
        if (a === b || a.row !== b.row) continue;
        if (a.line === b.line) assert.ok(a.to < b.from || b.to < a.from, `${a.name} over ${b.name} at ${width}`);
        // The line of a name further up passes those under it.
        if (a.row === "top" && a.line > b.line) assert.ok(a.at <= b.x || a.at >= b.to, `the line of ${a.name} through ${b.name} at ${width}`);
      }
    }
    // Every date has its line. Only on a phone one has no name: it is longer than the room on either side of its line.
    assert.equal(layout.markers.length, 6);
    assert.deepEqual(layout.markers.filter((m) => !m.label).map((m) => m.name), width < 400 ? ["A name that is rather long"] : [], `at ${width}`);
  }
});

test("dates that are close have their names on lines of their own, next to their lines, and the plot gives them the room", () => {
  // The three dates within a few months make stairs: the one furthest right is lowest.
  const chart = layoutTime({ ...input, markers, width: 700 });
  const of = (name: string) => chart.markers.find((m) => m.name === name)!;
  assert.deepEqual(["Close by", "A name that is rather long", "Car paid off"].map((name) => of(name).label!.line), [0, 1, 2]);
  for (const name of ["Close by", "A name that is rather long", "Car paid off"]) {
    // Its dot is on its line, which ends there.
    assert.equal(of(name).label!.dot, of(name).x);
    assert.equal(of(name).y1, of(name).label!.y - 4);
  }
  // One with no other date under it has its name above its line.
  const later = of("Later");
  assert.equal(later.label!.line, 0);
  assert.ok(later.label!.from < later.x && later.label!.to > later.x);
  // As many lines of names as were used: three above, one below. Without dates there is only today.
  assert.equal(chart.plot.top, 6 + 3 * 14);
  assert.equal(chart.plot.bottom, 260 - 20 - 14);
  assert.equal(layoutTime(input).plot.top, 6 + 14);
  // Near the right edge a name is to the left of its line.
  const edge = layoutTime({ ...input, markers: [{ day: d("2030-12-31"), name: "The end of it all" }, { day: d("2030-11-30"), name: "Just before it" }] });
  const [before, end] = [edge.markers.find((m) => m.name === "Just before it")!, edge.markers.find((m) => m.name === "The end of it all")!];
  assert.ok(end.label!.to <= end.x + 3 && before.label!.to <= before.x + 3);
  assert.deepEqual([before.label!.line, end.label!.line], [0, 1]);
});

test("when there are more dates in one place than lines of names, the first ones given are named and all have their line", () => {
  const many: Marker[] = Array.from({ length: 9 }, (_, i) => ({ day: d("2028-01-01") + i * 7, name: `Date number ${i + 1}` }));
  const layout = layoutTime({ ...input, markers: many });
  assert.equal(layout.markers.length, 10);
  // A chart this high has four lines of names: today has its own place, further left.
  assert.deepEqual(layout.markers.filter((m) => m.label && !m.today).map((m) => m.name), ["Date number 1", "Date number 2", "Date number 3", "Date number 4"]);
  assert.equal(layout.plot.top, 6 + 4 * 14);
  for (const m of layout.markers) assert.deepEqual([m.y2, m.label ? true : m.y1 === layout.plot.top], [layout.plot.bottom, true]);
  // A name above its line would take the room of the lowest of them: it goes next to its line, and all keep theirs.
  const beside = layoutTime({ ...input, markers: [...many, { day: d("2030-04-13"), name: "X1" }] });
  const x1 = beside.markers.find((m) => m.name === "X1")!;
  assert.deepEqual([x1.label!.line, x1.label!.dot], [0, x1.x]);
  assert.equal(beside.markers.filter((m) => m.label).length, 6);
  // A higher chart has more.
  assert.equal(layoutTime({ ...input, height: 384, markers: many }).markers.filter((m) => m.label && !m.today).length, 6);
});

test("the readout stops on the days with a point and on the dates between them", () => {
  const layout = layoutTime({ ...input, markers });
  assert.ok(layout.stops.includes(d("2027-06-01")) && !layout.days.includes(d("2027-06-01")));
  assert.equal(layout.stops.length, layout.days.length + 5);
  assert.deepEqual(readingAt(layout, d("2027-06-01")).markers, ["Car paid off"]);
});

test("series are named at their ends on a wide chart only, and names that would touch are left out", () => {
  assert.deepEqual(layoutTime(input).endLabels, []);
  const wide = layoutTime({ ...input, width: 1000, mode: "lines" });
  assert.deepEqual(wide.endLabels.map((e) => e.series.id), ["Savings", "Funds", "Mortgage"]);
  assert.ok(wide.plot.right < 1000 - 40);
  const close = layoutTime({ ...input, width: 1000, mode: "lines", series: [savings, { ...savings, id: "Twin", name: "Twin" }, mortgage] });
  assert.deepEqual(close.endLabels.map((e) => e.series.id), ["Savings", "Mortgage"]);
  // In a stack, an area too thin for a name has none.
  const stacked = layoutTime({ ...input, width: 1000, series: [series("Thin", 1000, 100), funds, mortgage] });
  assert.deepEqual(stacked.endLabels.map((e) => e.series.id), ["Funds", "Mortgage"]);
});

test("a reading has every series on a day, their sum, the band and the dates", () => {
  const layout = layoutTime({ ...input, total, markers: [{ day: d("2028-12-31"), name: "Halfway" }] });
  const r = readingAt(layout, d("2028-12-31"), total);
  assert.equal(r.date, "2028-12-31");
  assert.deepEqual(r.values.map((v) => v.point?.value), [250_000, 775_000, -2_775_000]);
  assert.equal(r.sum, -1_750_000);
  assert.deepEqual(r.band, { lo: -2_600_000, hi: -1_100_000 });
  assert.deepEqual(r.markers, ["Halfway"]);
  // Between two points: along the line. Before the first point: nothing.
  assert.equal(readingAt(layout, d("2025-03-31") + 45.5).values[0]!.point?.value, 105_000);
  assert.equal(readingAt(layout, d("2020-01-01")).values[0]!.point, undefined);
  assert.equal(readingAt(layout, d("2028-12-31"), total, false).band, undefined);
});

test("a series that turns negative moves below zero where it crosses, not before", () => {
  const credit: TimeSeries = { id: "Credit", name: "Credit", history: [{ day: 0, value: 1000 }, { day: 100, value: -1000 }] };
  const other: TimeSeries = { id: "Other", name: "Other", history: [{ day: 0, value: 500 }, { day: 100, value: 500 }] };
  const layout = layoutTime({ series: [other, credit], mode: "stacked", width: 326, height: 260 });
  // Two shapes: one above zero that ends in the middle, and one below that starts there.
  assert.equal((layout.areas[1]!.past.match(/Z/g) ?? []).length, 2);
  const middle = layout.x(50).toFixed(1).replace(/\.0$/, "");
  assert.ok(layout.areas[1]!.past.includes(`L${middle} ${layout.y(500).toFixed(1).replace(/\.0$/, "")}`));
});

test("no series, or no room, draws nothing and doesn't fail", () => {
  const empty = layoutTime({ series: [], mode: "stacked", width: 326, height: 260 });
  assert.deepEqual([empty.areas, empty.lines, empty.days], [[], [], []]);
  const tiny = layoutTime({ ...input, width: 30, height: 30 });
  assert.deepEqual([tiny.areas, tiny.lines], [[], []]);
  const hidden = layoutTime({ ...input, hidden: new Set(["Savings", "Funds", "Mortgage"]) });
  assert.deepEqual(hidden.areas, []);
});

test("thirty series with thirty years of months and 2,000 days of history are thinned to the width", () => {
  const many: TimeSeries[] = Array.from({ length: 30 }, (_, s) => ({
    id: `s${s}`,
    name: `Series ${s}`,
    history: Array.from({ length: 2000 }, (_, i) => ({ day: 18000 + i, value: (s % 5 === 0 ? -1 : 1) * (1000 + i * (s + 1) + Math.sin(i / 20 + s) * 300) })),
    forecast: Array.from({ length: 360 }, (_, i) => ({ day: 20000 + i * 30, value: (s % 5 === 0 ? -1 : 1) * (5_000_000 + i * 500), lo: 0, hi: 9_000_000 })),
  }));
  const count = (path: string) => (path.match(/[ML]/g) ?? []).length;
  const stacked = layoutTime({ series: many, mode: "stacked", width: 326, height: 260 });
  // An area is its top and its bottom: twice its days, of which there are at most two for three pixels.
  for (const a of stacked.areas) assert.ok(count(a.past) + count(a.future) <= 2 * (326 / 1.5 + 4), String(count(a.past) + count(a.future)));
  const lines = layoutTime({ series: many, mode: "lines", width: 326, height: 260 });
  for (const l of lines.lines) assert.ok(count(l.past) + count(l.future) <= 4 * 326, String(count(l.past) + count(l.future)));
  assert.equal(lines.days.length, 2360);
  const started = performance.now();
  for (let i = 0; i < 5; i++) layoutTime({ series: many, mode: i % 2 ? "lines" : "stacked", width: 326 + i, height: 260 });
  assert.ok(performance.now() - started < 2000, "five layouts take under two seconds, even on a slow machine");
});

test("a small debt doesn't get a whole step of empty room below zero", () => {
  const big = series("Property", 4_000_000, 100_000);
  const card = { id: "Card", name: "Card", history: big.history.map((p) => ({ day: p.day, value: -7_200 })), forecast: big.forecast!.map((p) => ({ day: p.day, value: -7_200 })) };
  const layout = layoutTime({ ...input, series: [big, card] });
  const values = layout.yTicks.map((t) => Math.round(layout.y.invert(t.y)));
  assert.equal(values[0], 0);
  // The debt is still inside the plot, just under the zero line.
  const debt = layout.y(-7_200);
  assert.ok(debt > layout.y(0) && debt <= layout.plot.bottom, `${debt} in ${layout.y(0)}..${layout.plot.bottom}`);
  assert.ok(layout.plot.bottom - layout.y(0) < 12);
});
