// What the charts share: their size on screen, the legend, and the table that says the same as the picture.
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type Paint, painted } from "./colors.ts";

export interface Size {
  width: number;
  height: number;
}

/**
 * The size of an element as it is on screen. A chart is drawn at its real
 * size, so text and lines are never scaled, and its box has a height from the
 * stylesheet before anything is drawn, so nothing jumps.
 */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const [width, height] = [Math.floor(entry!.contentRect.width), Math.floor(entry!.contentRect.height)];
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** A small mark in a series' color next to its name: a square for an area, a stroke for a line. */
export function Swatch(props: { paint: Paint; shape?: "area" | "line" }) {
  return <span {...painted(props.paint, `chart-swatch chart-swatch-${props.shape ?? "area"}`)} aria-hidden="true" />;
}

export interface LegendItem {
  id: string;
  name: string;
  paint: Paint;
  /** What it is on the day that the chart reads. */
  value: string;
  hidden: boolean;
}

/** The series by name, each with its value, and a button that hides or shows it. */
export function Legend(props: { items: LegendItem[]; shape: "area" | "line"; onToggle: (id: string) => void; onFocus: (id: string | null) => void; children?: ComponentChildren }) {
  return (
    <ul class="chart-legend">
      {props.items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            class="chart-button chart-legend-item"
            aria-pressed={!item.hidden}
            title={item.hidden ? `Show ${item.name}` : `Hide ${item.name}`}
            onClick={() => props.onToggle(item.id)}
            onPointerEnter={(e) => e.pointerType === "mouse" && !item.hidden && props.onFocus(item.id)}
            onPointerLeave={() => props.onFocus(null)}
          >
            <Swatch paint={item.paint} shape={props.shape} />
            <span class="chart-legend-name">{item.name}</span>
            <span class="chart-legend-value">{item.hidden ? "" : item.value}</span>
          </button>
        </li>
      ))}
      {props.children}
    </ul>
  );
}

/**
 * The numbers of a chart as a table, for a screen reader, a keyboard, and
 * anyone who wants them exact. Its rows are made when it's opened.
 */
export function TableView(props: { summary?: string; children: () => ComponentChildren }) {
  const [open, setOpen] = useState(false);
  return (
    <details class="chart-table" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{props.summary ?? "Show as a table"}</summary>
      {open && <div class="chart-table-scroll">{props.children()}</div>}
    </details>
  );
}
