// The two charts of the dashboard, and the tooltip they share. Lines are
// neutral; the accent colour always and only means "a record".
import type { ComponentChildren, TargetedKeyboardEvent } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { niceTicks } from "../log/stats.ts";

// ---- tooltip --------------------------------------------------------------

// A mouse shows it by hovering and opens with a click. A finger can't hover, so
// a first tap shows it and a second tap on the same spot opens.

let tip: HTMLElement | undefined;
let owner: Element | undefined; // what the tooltip is about
let release: (() => void) | undefined; // called when it goes away
let touch = false; // the last press was not a mouse

addEventListener(
  "pointerdown",
  (e) => {
    touch = e.pointerType !== "mouse";
    if (touch && !owner?.contains(e.target as Node)) hideTip();
  },
  true,
);
addEventListener("scroll", () => hideTip(), { capture: true, passive: true });

export type TipLines = (string | false | undefined)[];

/** Shows lines of text above a point on screen. The first line is the value. */
function showTip(el: Element, x: number, y: number, [value, ...rest]: TipLines, onHide?: () => void): void {
  if (owner !== el) hideTip();
  [owner, release] = [el, onHide];
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "tip";
    tip.setAttribute("aria-hidden", "true");
    document.body.append(tip);
  }
  const line = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });
  tip.replaceChildren(line("strong", value || ""), ...rest.flatMap((text) => (text ? [line("span", text)] : [])));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  const left = Math.min(innerWidth - width - 8, Math.max(8, x - width / 2));
  const top = y - height - 12 < 8 ? y + 16 : y - height - 12;
  tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

export function hideTip(): void {
  if (tip) tip.hidden = true;
  const done = release;
  owner = release = undefined;
  done?.();
}

/** A link with a tooltip. For the mouse only: the same has to be somewhere else for the keyboard. */
export function Mark(props: { class: string; href: string; lines: () => TipLines; onOpen: () => void; "data-level"?: string | number; children?: ComponentChildren }) {
  const { lines, onOpen, ...rest } = props;
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => void (owner === ref.current && hideTip()), []);
  const show = (el: Element) => {
    const r = el.getBoundingClientRect();
    showTip(el, r.left + r.width / 2, r.top, lines());
  };
  return (
    <a
      {...rest}
      ref={ref}
      tabIndex={-1}
      onPointerEnter={(e) => e.pointerType === "mouse" && show(e.currentTarget)}
      onPointerLeave={(e) => e.pointerType === "mouse" && hideTip()}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        if (touch && owner !== e.currentTarget) return show(e.currentTarget);
        hideTip();
        onOpen();
      }}
    />
  );
}

// ---- charts ---------------------------------------------------------------

type Spot = [x: number, y: number];

const line = (spots: Spot[]) => spots.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** A word-sized trend. `record`: the last workout set a record. */
export function Sparkline(props: { points: { at: number; value: number }[]; from: number; to: number; record: boolean; width?: number; height?: number }) {
  const { points, from, to, record, width = 150, height = 30 } = props;
  const pad = 5;
  const values = points.map((p) => p.value);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const x = (t: number) => pad + ((t - from) / (to - from || 1)) * (width - 2 * pad);
  const y = (v: number) => (max === min ? height / 2 : height - pad - ((v - min) / (max - min)) * (height - 2 * pad));
  const spots = points.map((p): Spot => [x(p.at), y(p.value)]);
  const [ex, ey] = spots.at(-1)!;
  return (
    <svg class="spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <path class="spark-line" d={line(spots)} />
      <circle class={record ? "dot record" : "dot"} cx={ex} cy={ey} r={3.5} />
    </svg>
  );
}

/** Month labels that fit: about one per 64 px. */
function monthTicks(from: number, to: number, width: number): number[] {
  const start = new Date(from);
  const months: number[] = [];
  for (let i = 1; ; i++) {
    const at = new Date(start.getFullYear(), start.getMonth() + i, 1).getTime();
    if (at > to) break;
    months.push(at);
  }
  const every = [1, 2, 3, 6, 12, 24, 60].find((n) => (months.length / n) * 64 <= width) ?? 120;
  return months.filter((at) => {
    const d = new Date(at);
    return (d.getFullYear() * 12 + d.getMonth()) % every === 0;
  });
}

function monthLabel(at: number, i: number): string {
  const d = new Date(at);
  const year = i === 0 || d.getMonth() === 0;
  return d.toLocaleDateString(undefined, year ? { month: "short", year: "numeric" } : { month: "short" });
}

export interface Point {
  at: number;
  value: number;
  record: boolean;
  /** What the tooltip says. */
  lines: TipLines;
}

const DAY = 86_400_000;
const MARGIN = { top: 12, right: 14, bottom: 28, left: 52 };

/** Where everything goes in a chart of this size. */
function layout(points: Point[], width: number, height: number) {
  const m = MARGIN;
  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const [lo, hi] = [ticks[0]!, ticks.at(-1)!];
  let [from, to] = [points[0]!.at, points.at(-1)!.at];
  if (from === to) [from, to] = [from - 7 * DAY, to + 7 * DAY];
  const x = (t: number) => m.left + 6 + ((t - from) / (to - from)) * (width - m.left - m.right - 12);
  const y = (v: number) => height - m.bottom - ((v - lo) / (hi - lo)) * (height - m.top - m.bottom);
  const inner = width - m.left - m.right;
  // Past a certain density only records and the last workout keep a dot.
  const roomy = inner / points.length > 13;
  const spots = points.map((p): Spot => [x(p.at), y(p.value)]);
  return {
    spots,
    ticks: ticks.map((v) => ({ v, y: y(v) })),
    months: monthTicks(from, to, inner)
      .filter((at) => x(at) < width - m.right - 24)
      .map((at, i) => ({ x: x(at), text: monthLabel(at, i) })),
    dots: points
      .map(({ record }, i) => ({ record, spot: spots[i]! }))
      .filter(({ record }, i) => roomy || record || i === points.length - 1)
      .sort((a, b) => Number(a.record) - Number(b.record)),
  };
}

/** A line over time with a crosshair that snaps to the nearest workout. */
export function LineChart<P extends Point>(props: {
  /** Oldest first. */
  points: P[];
  /** What the chart shows, for screen readers. */
  label: string;
  fmt: (value: number) => string;
  height: number;
  /** Called with a point when it's clicked, or Enter is pressed. */
  onPick: (point: P) => void;
}) {
  const { points, height } = props;
  const box = useRef<HTMLDivElement>(null);
  // Drawn at its real width, so text and strokes are never scaled.
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState(-1);
  const pressed = useRef(-1); // what was selected when the press began
  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (owner === el) hideTip();
    };
  }, []);
  // Other points, such as for another period: what was selected is gone.
  useEffect(() => () => void (owner === box.current && hideTip()), [points.length, points[0]?.at, points[0]?.value]);

  const chart = width > 0 ? layout(points, width, height) : undefined;
  const cross = chart?.spots[selected];
  const select = (i: number) => {
    const spot = chart?.spots[i];
    if (!spot) return hideTip();
    const r = box.current!.getBoundingClientRect();
    showTip(box.current!, r.left + spot[0], r.top + spot[1], points[i]!.lines, () => setSelected(-1));
    setSelected(i);
  };
  const nearest = (clientX: number) => {
    const x = clientX - box.current!.getBoundingClientRect().left;
    const spots = chart?.spots ?? [];
    return spots.reduce((best, [sx], i) => (Math.abs(sx - x) < Math.abs(spots[best]![0] - x) ? i : best), 0);
  };
  const onKeyDown = (e: TargetedKeyboardEvent<HTMLElement>) => {
    const from = selected < 0 ? points.length : selected;
    if (e.key === "ArrowLeft") select(Math.max(0, from - 1));
    else if (e.key === "ArrowRight") select(Math.min(points.length - 1, from + 1));
    else if (e.key === "Escape") select(-1);
    else if (e.key === "Enter" && selected >= 0) props.onPick(points[selected]!);
    else return;
    e.preventDefault();
  };
  return (
    <div
      ref={box}
      class="chart"
      tabIndex={0}
      role="img"
      aria-label={props.label}
      style={{ height: `${height}px` }}
      onPointerMove={(e) => select(nearest(e.clientX))}
      onPointerLeave={(e) => e.pointerType === "mouse" && select(-1)}
      onBlur={() => owner === box.current && select(-1)}
      onPointerDownCapture={() => (pressed.current = selected)}
      onClick={(e) => {
        const i = nearest(e.clientX);
        if (touch && i !== pressed.current) return select(i);
        hideTip();
        props.onPick(points[i]!);
      }}
      onKeyDown={onKeyDown}
    >
      {chart && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {chart.ticks.map(({ v, y }) => (
            <g key={v}>
              <line class="grid" x1={MARGIN.left} x2={width - MARGIN.right} y1={y} y2={y} />
              <text class="tick" x={MARGIN.left - 10} y={y + 4} text-anchor="end">
                {props.fmt(v)}
              </text>
            </g>
          ))}
          {chart.months.map(({ x, text }) => (
            <text key={x} class="tick" x={x} y={height - 6} text-anchor="middle">
              {text}
            </text>
          ))}
          <path class="line" d={line(chart.spots)} />
          {chart.dots.map(({ record, spot }) => (
            <circle key={spot[0]} class={record ? "dot record" : "dot"} cx={spot[0]} cy={spot[1]} r={4} />
          ))}
          {cross && (
            <g class="cross">
              <line x1={cross[0]} x2={cross[0]} y1={MARGIN.top} y2={height - MARGIN.bottom} />
              <circle cx={cross[0]} cy={cross[1]} r={6} />
            </g>
          )}
        </svg>
      )}
    </div>
  );
}
