// A whole and its parts: a ring for the picture, and next to it the list with
// every part's amount and share, which is what a screen reader and a keyboard
// get, and how small parts are read.
import { useState } from "preact/hooks";
import { amount, percent } from "../format.ts";
import { painted } from "./colors.ts";
import { Swatch } from "./parts.tsx";
import { OTHER, type RingPart, arcPath, partPaint, ringArcs } from "./ring.ts";

export type { RingPart } from "./ring.ts";

export interface RingProps {
  /** What the whole is, for screen readers and in the middle of the ring: "Assets". */
  label: string;
  /** In the order of the ring, clockwise from the top, and of the list. Parts that aren't above zero are only in the list. */
  parts: readonly RingPart[];
  /** The part that is picked, if the screen keeps it. Otherwise the ring does. */
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  /** SEK without one. */
  currency?: string;
}

const SIZE = 200;
const [INNER, OUTER] = [68, 94];

const share = (fraction: number): string => percent(fraction, fraction < 0.1 ? 1 : 0);

export function Ring(props: RingProps) {
  const { parts, currency } = props;
  const [own, setOwn] = useState<string | null>(null);
  const selected = props.selected !== undefined ? props.selected : own;
  const select = (id: string | null) => {
    const next = id === selected ? null : id;
    if (props.onSelect) props.onSelect(next);
    else setOwn(next);
  };
  const { total, arcs } = ringArcs(parts);
  const picked = arcs.find((a) => a.id === selected) ?? arcs.find((a) => selected !== null && a.parts.includes(selected));
  const lit = (id: string) => !picked || picked.parts.includes(id);
  const middle = picked ? { name: picked.id === OTHER ? `${picked.parts.length} small parts` : (parts.find((p) => p.id === picked.id)?.name ?? ""), value: picked.value, share: picked.share } : undefined;
  return (
    <figure class="chart chart-ring">
      <div class="chart-ring-picture">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          {arcs.length === 0 && <path class="chart-ring-empty" d={arcPath(SIZE / 2, SIZE / 2, INNER, OUTER, 0, 1)} fill-rule="evenodd" />}
          {arcs.map((arc) => {
            const on = picked?.id === arc.id;
            const d = arcPath(SIZE / 2, SIZE / 2, INNER - (on ? 3 : 0), OUTER + (on ? 4 : 0), arc.start, arc.end, 2);
            const mark = arc.paint ? painted(arc.paint, "chart-arc") : { class: "chart-arc chart-arc-other" };
            return <path key={arc.id} {...mark} class={`${mark.class}${picked && !on ? " chart-dim" : ""}`} d={d} fill-rule="evenodd" onClick={() => select(arc.id)} />;
          })}
        </svg>
        <p class="chart-ring-middle">
          <span>{middle ? middle.name : props.label}</span>
          <strong>{amount(middle ? middle.value : total, currency)}</strong>
          {middle && <span>{share(middle.share)}</span>}
        </p>
      </div>
      <ul class="chart-ring-list" aria-label={props.label}>
        {parts.map((part, index) => {
          const open = selected === part.id && !!part.items?.length;
          return (
            <li key={part.id} class={lit(part.id) ? undefined : "chart-dim"}>
              <button type="button" class="chart-button chart-ring-row" aria-pressed={selected === part.id} aria-expanded={part.items?.length ? open : undefined} onClick={() => select(part.id)}>
                {/* A part keeps its own color here, also when the ring has it in the grey arc of the small ones. */}
                {part.value > 0 ? <Swatch paint={partPaint(part, index)} /> : <span class="chart-swatch chart-swatch-none" aria-hidden="true" />}
                <span class="chart-ring-name">{part.name}</span>
                <span class="chart-ring-amount">{amount(part.value, currency)}</span>
                <span class="chart-ring-share">{part.value > 0 && total > 0 ? share(part.value / total) : ""}</span>
              </button>
              {open && (
                <ul class="chart-ring-items">
                  {part.items!.map((item, i) => (
                    <li key={i}>
                      <span>{item.name}</span>
                      <span>{amount(item.value, currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
