// The chart over time: what was and what is expected in one picture. As a
// stack, each group is an area, with the sum as a line and a band around its
// forecast. As lines, each group has its own line and band.
import type { ComponentChildren, TargetedKeyboardEvent, TargetedPointerEvent } from "preact";
import { useEffect, useId, useMemo, useState } from "preact/hooks";
import { type Day, dateOf } from "../../calc/day.ts";
import { amount, amountRange, compactAmount, fromToday, shortDate } from "../format.ts";
import { painted } from "./colors.ts";
import { estimate, measureIn } from "./measure.ts";
import { Legend, Swatch, TableView, useSize } from "./parts.tsx";
import { type Point, lastPerPeriod, nearest } from "./points.ts";
import { type Marker, type Reading, TICK_SIZE, type TimeLayout, type TimeMode, type TimeSeries, layoutTime, prepare, readingAt } from "./time.ts";

export type { Marker, TimeMode, TimeSeries } from "./time.ts";
export type { Point } from "./points.ts";

export interface TimeChartProps {
  /** What the chart shows, for screen readers: "Net worth by account type". */
  label: string;
  /** The groups, in the order of the legend. In a stack the first is nearest to zero. */
  series: readonly TimeSeries[];
  /** A stack of areas with their sum, or a line each. A stack by default. */
  mode?: TimeMode;
  /**
   * The forecast of the sum of all series, with `lo` and `hi`: the band of a
   * stack. It is drawn while every series is shown, as the band of a part
   * can't be had from that of the whole.
   */
  total?: readonly Point[];
  /** What the sum of a stack is called: "Net worth". */
  totalLabel?: string;
  /** What a band is: "80 % of outcomes". */
  bandLabel?: string;
  /** Special Dates and Events. Each gets a line, and a name in this order while there is room. */
  markers?: readonly Marker[];
  today?: Day;
  /** The first and the last day to show. Without them, all there is. */
  from?: Day;
  to?: Day;
  /** In a chart of lines: the amounts shown start at the lowest one instead of at zero. */
  close?: boolean;
  /** The ids of the series that aren't shown, if the screen keeps them. Otherwise the chart does. */
  hidden?: ReadonlySet<string>;
  onToggle?: (id: string) => void;
  /** SEK without one. */
  currency?: string;
}

const NONE: ReadonlySet<string> = new Set();

export function TimeChart(props: TimeChartProps) {
  const { mode = "stacked", currency, total, today } = props;
  const [own, setOwn] = useState(NONE);
  const hidden = props.hidden ?? own;
  const toggle = (id: string) => {
    if (props.onToggle) return props.onToggle(id);
    const next = new Set(own);
    if (!next.delete(id)) next.add(id);
    setOwn(next);
  };
  const [box, size] = useSize<HTMLDivElement>();
  const ready = size.width > 0;
  const measure = useMemo(() => (box.current ? measureIn(box.current) : estimate), [ready]);
  const all = useMemo(() => prepare(props.series), [props.series]);
  const layout = useMemo(
    () => layoutTime({ series: props.series, hidden, mode, total, markers: props.markers, today, from: props.from, to: props.to, close: props.close, width: size.width, height: size.height, currency, measure }, all),
    [all, hidden, mode, total, props.markers, today, props.from, props.to, props.close, size.width, size.height, currency, measure],
  );
  const complete = layout.drawn.length === all.length;

  // The day that the readout is about: where the pointer or the keyboard put it, or else the latest that was recorded.
  const [picked, setPicked] = useState<number | null>(null);
  const [byKeys, setByKeys] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const days = layout.stops;
  const rest = useMemo(() => restingDay(layout, today), [layout, today]);
  const at = picked === null ? -1 : nearest(days, picked);
  const day = at < 0 ? rest : days[at]!;
  const reading = useMemo(() => readingAt(layout, day, total, complete), [layout, day, total, complete]);

  // A finger leaves its day selected. A press anywhere else lets go of it.
  useEffect(() => {
    if (picked === null) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setPicked(null);
    addEventListener("pointerdown", away, true);
    return () => removeEventListener("pointerdown", away, true);
  }, [picked === null]);

  const pick = (e: TargetedPointerEvent<HTMLElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = nearest(days, layout.x.invert(Math.min(Math.max(x, layout.plot.left), layout.plot.right)));
    setByKeys(false);
    if (i >= 0) setPicked(days[i]!);
  };
  const onKeyDown = (e: TargetedKeyboardEvent<HTMLElement>) => {
    const from = at < 0 ? nearest(days, rest) : at;
    const page = Math.max(1, Math.round(days.length / 10));
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, PageDown: from - page, PageUp: from + page, Home: 0, End: days.length - 1 }[e.key];
    if (e.key === "Escape") setPicked(null);
    else if (to !== undefined && days.length) setPicked(days[Math.min(days.length - 1, Math.max(0, to))]!);
    else return;
    setByKeys(true);
    e.preventDefault();
  };

  const ids = useId();
  const plot = useMemo(() => ready && <Plot layout={layout} ids={ids} mode={mode} focus={focus} width={size.width} height={size.height} />, [layout, focus, ready, mode]);
  const single = layout.drawn.length === 1 && all.length === 1 ? reading.values[0] : undefined;
  const band = mode === "stacked" ? reading.band : single?.point?.lo !== undefined && single.point.hi !== undefined ? { lo: single.point.lo, hi: single.point.hi } : undefined;
  const banded = !!layout.band || layout.lines.some((l) => l.band);
  const date = dateOf(Math.round(day));
  // The amount that the readout leads with: the sum of a stack, or the only line. Several lines have theirs in the legend.
  const value = mode === "stacked" ? layout.drawn.length > 0 && { name: props.totalLabel ?? "Total", text: amount(reading.sum, currency) } : single && { name: single.series.name, text: single.point ? amount(single.point.value, currency) : "–" };

  return (
    <figure class="chart chart-time" data-mode={mode} data-many={layout.drawn.length > 4 ? "" : undefined}>
      <div class="chart-readout" aria-live={byKeys ? "polite" : "off"}>
        {days.length > 0 && (
          <p class="chart-readout-when">
            <strong>{shortDate(date)}</strong>
            <span>{[today !== undefined && fromToday(dateOf(today), date), ...reading.markers].filter(Boolean).join(" · ")}</span>
          </p>
        )}
        {days.length > 0 && value && (
          <p class="chart-readout-value">
            {mode === "stacked" && <span class="chart-key-net" aria-hidden="true" />}
            <span>{value.name}</span>
            <strong>{value.text}</strong>
            {band && <span class="chart-readout-band">{amountRange(band.lo, band.hi, currency)}</span>}
          </p>
        )}
      </div>
      <div
        ref={box}
        class="chart-plot"
        tabIndex={0}
        role="slider"
        aria-label={props.label}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, days.length - 1)}
        aria-valuenow={Math.max(0, nearest(days, day))}
        aria-valuetext={days.length ? spoken(reading, mode, props.totalLabel ?? "Total", currency) : "Nothing to show"}
        onPointerDown={pick}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.pressure > 0) && pick(e)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}
        onKeyDown={onKeyDown}
      >
        {plot}
        {ready && picked !== null && at >= 0 && <Crosshair layout={layout} reading={reading} mode={mode} />}
      </div>
      {all.length > 1 && (
        <Legend
          shape={mode === "stacked" ? "area" : "line"}
          items={all.map((s) => ({ id: s.id, name: s.name, paint: s.paint, hidden: hidden.has(s.id), value: valueOf(reading, s.id, currency) }))}
          onToggle={toggle}
          onFocus={setFocus}
        >
          {banded && props.bandLabel && (
            <li class="chart-legend-note">
              <span class="chart-swatch chart-swatch-band" aria-hidden="true" />
              {props.bandLabel}
            </li>
          )}
        </Legend>
      )}
      {all.length <= 1 && banded && props.bandLabel && (
        <p class="chart-legend-note">
          <span class="chart-swatch chart-swatch-band" aria-hidden="true" />
          {props.bandLabel}
        </p>
      )}
      <TableView>{() => <Table layout={layout} mode={mode} total={total} complete={complete} totalLabel={props.totalLabel ?? "Total"} currency={currency} markers={props.markers} />}</TableView>
    </figure>
  );
}

/** Where the readout is while nothing is picked: the latest day with a point up to today, or the last of the history. */
function restingDay(layout: TimeLayout, today: Day | undefined): number {
  const { days, drawn } = layout;
  if (!days.length) return today ?? layout.to;
  const ends = drawn.flatMap((s) => (s.joined.split >= 0 ? [s.joined.points[s.joined.split]!.day] : []));
  const until = today ?? (ends.length ? Math.max(...ends) : days.at(-1)!);
  let i = nearest(days, until);
  if (days[i]! > until && i > 0) i--;
  return days[i]!;
}

function valueOf(reading: Reading, id: string, currency?: string): string {
  const point = reading.values.find((v) => v.series.id === id)?.point;
  return point ? compactAmount(point.value, currency) : "–";
}

/** The readout in words, for a screen reader. */
function spoken(reading: Reading, mode: TimeMode, totalLabel: string, currency?: string): string {
  const parts = [shortDate(reading.date)];
  if (mode === "stacked") parts.push(`${totalLabel} ${amount(reading.sum, currency)}`);
  if (reading.band) parts.push(`between ${amount(reading.band.lo, currency)} and ${amount(reading.band.hi, currency)}`);
  for (const { series, point } of reading.values) {
    if (!point) continue;
    const bounds = mode === "lines" && point.lo !== undefined && point.hi !== undefined ? `, between ${amount(point.lo, currency)} and ${amount(point.hi, currency)}` : "";
    parts.push(`${series.name} ${amount(point.value, currency)}${bounds}`);
  }
  return [...parts, ...reading.markers].join(". ");
}

/** Everything that stays as it is while a finger moves over the chart. */
function Plot(props: { layout: TimeLayout; ids: string; mode: TimeMode; focus: string | null; width: number; height: number }) {
  const { layout, ids, focus, width, height } = props;
  const { plot } = layout;
  const [clip, hatch] = [`${ids}c`, `${ids}h`];
  const dim = (id: string) => (focus !== null && focus !== id ? " chart-dim" : "");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect x={plot.left} y={plot.top - 1} width={Math.max(0, plot.right - plot.left)} height={Math.max(0, plot.bottom - plot.top + 2)} />
        </clipPath>
        {["", "-ink"].map((kind) => (
          <pattern key={kind} id={hatch + kind} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line class={`chart-hatch${kind}`} x1="0" y1="0" x2="0" y2="5" />
          </pattern>
        ))}
      </defs>
      {layout.yTicks.map((t) => (
        <g key={t.y}>
          <line class={t.zero ? "chart-grid chart-zero" : "chart-grid"} x1={plot.left} x2={plot.right} y1={t.y} y2={t.y} />
          <text class="chart-tick" x={plot.left - 8} y={t.y + 4} text-anchor="end">
            {t.label}
          </text>
        </g>
      ))}
      {layout.xTicks.map((t) => (
        <g key={t.x}>
          <line class="chart-grid" x1={t.x} x2={t.x} y1={plot.bottom} y2={plot.bottom + 4} />
          <text class="chart-tick" x={t.x} y={plot.bottom + 16} text-anchor="middle">
            {t.label}
          </text>
        </g>
      ))}
      <g clip-path={`url(#${clip})`}>
        {layout.areas.map((a) => {
          const p = painted(a.series.paint, `chart-area${dim(a.series.id)}`);
          return (
            <g key={a.series.id} {...p}>
              <path class="chart-past" d={a.past} />
              <path class="chart-future" d={a.future} />
              {a.series.paint.second && <path class="chart-area-hatch" d={a.past + a.future} style={{ fill: `url(#${hatch})` }} />}
            </g>
          );
        })}
        {layout.lines.map((l) => l.band && <path key={l.series.id} {...painted(l.series.paint, `chart-band${dim(l.series.id)}`)} d={l.band} />)}
        {layout.band && (
          <g class="chart-band chart-band-total">
            <path d={layout.band} />
            <path d={layout.band} fill={`url(#${hatch}-ink)`} />
          </g>
        )}
        {layout.lines.map(
          (l) =>
            l.others.length > 0 && (
              <g key={l.series.id} {...painted(l.series.paint, `chart-line chart-others${dim(l.series.id)}`)}>
                {l.others.map((d, i) => (
                  <path key={i} d={d} />
                ))}
              </g>
            ),
        )}
        {layout.lines.map((l) => (
          <g key={l.series.id} {...painted(l.series.paint, `chart-line${dim(l.series.id)}`)}>
            <path class="chart-past" d={l.past} />
            <path class="chart-future" d={l.future} />
          </g>
        ))}
        {layout.net && (
          <g class="chart-line chart-net">
            <path class="chart-halo" d={layout.net.past + layout.net.future} />
            <path class="chart-past" d={layout.net.past} />
            <path class="chart-future" d={layout.net.future} />
          </g>
        )}
      </g>
      {layout.markers.map((m, i) => (
        <g key={i} class={m.today ? "chart-marker chart-today" : "chart-marker"} style={m.color ? { "--c": m.color } : undefined}>
          <line x1={m.x} x2={m.x} y1={m.y1} y2={m.y2} />
          {m.label?.dot !== undefined && <circle cx={m.label.dot} cy={m.label.y - 4} r={3} />}
          {m.label && (
            <text x={m.label.x} y={m.label.y} font-size={TICK_SIZE}>
              {m.name}
            </text>
          )}
        </g>
      ))}
      {layout.endLabels.map((e) => (
        <text key={e.series.id} class={`chart-end${dim(e.series.id)}`} x={plot.right + 8} y={e.y + 4} font-size={TICK_SIZE}>
          {e.series.name}
        </text>
      ))}
    </svg>
  );
}

/** The line at the day that is read, with a dot where it meets each line. */
function Crosshair(props: { layout: TimeLayout; reading: Reading; mode: TimeMode }) {
  const { layout, reading, mode } = props;
  const { plot } = layout;
  const x = layout.x(reading.day);
  const dots: ComponentChildren[] = [];
  if (mode === "stacked") dots.push(<circle class="chart-dot chart-net" cx={x} cy={layout.y(reading.sum)} r={4.5} />);
  else for (const { series, point } of reading.values) if (point) dots.push(<circle key={series.id} {...painted(series.paint, "chart-dot")} cx={x} cy={layout.y(point.value)} r={4.5} />);
  return (
    <svg class="chart-cross" width="100%" height="100%" aria-hidden="true">
      <line x1={x} x2={x} y1={plot.top} y2={plot.bottom} />
      {dots}
    </svg>
  );
}

/** The same numbers as rows: at most sixty days, the last of each month, quarter or year, which is how a long history stays readable. */
function Table(props: { layout: TimeLayout; mode: TimeMode; total?: readonly Point[]; complete: boolean; totalLabel: string; currency?: string; markers?: readonly Marker[] }) {
  const { layout, mode, currency } = props;
  const rows = lastPerPeriod(layout.days, 60).map((day) => readingAt(layout, day, props.total, props.complete));
  const banded = mode === "lines" && layout.drawn.length === 1 && layout.lines.some((l) => l.band);
  const markers = (props.markers ?? []).filter((m) => m.day >= layout.from && m.day <= layout.to).sort((a, b) => a.day - b.day);
  return (
    <>
      <table>
        <thead>
          <tr>
            <th scope="col">Date</th>
            {mode === "stacked" && <th scope="col">{props.totalLabel}</th>}
            {mode === "stacked" && layout.band && <th scope="col">Low to high</th>}
            {layout.drawn.map((s) => (
              <th key={s.id} scope="col">
                {s.name}
              </th>
            ))}
            {banded && <th scope="col">Low to high</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.day}>
              <th scope="row">{shortDate(r.date)}</th>
              {mode === "stacked" && <td>{amount(r.sum, currency)}</td>}
              {mode === "stacked" && layout.band && <td>{r.band ? `${amount(r.band.lo, currency)} to ${amount(r.band.hi, currency)}` : ""}</td>}
              {r.values.map(({ series, point }) => (
                <td key={series.id}>{point ? amount(point.value, currency) : ""}</td>
              ))}
              {banded && <td>{r.values[0]?.point?.lo !== undefined ? `${amount(r.values[0].point.lo, currency)} to ${amount(r.values[0].point.hi!, currency)}` : ""}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {markers.length > 0 && (
        <ul class="chart-dates">
          {markers.map((m, i) => (
            <li key={i}>
              <Swatch paint={{ color: m.color || "var(--chart-muted)", own: !!m.color, second: false }} shape="line" />
              {shortDate(dateOf(m.day))} {m.name}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
