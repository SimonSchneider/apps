// Pieces that the dashboard's screens have in common.
import type { ComponentChildren, TargetedKeyboardEvent } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { navigate } from "platform/ui/router.tsx";
import { allExercises } from "../log/edits.ts";
import { DEFAULT_EXERCISES, exerciseId } from "../log/logic.ts";
import { useApp } from "./context.tsx";

const DAY = 86_400_000;

/** A choice between a few things, side by side. */
export function Choice<T extends string>(props: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  return (
    <div class="choice" role="group" aria-label={props.label}>
      {props.options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === props.value} onClick={() => props.onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

const RANGES = [
  ["3m", "3 months"],
  ["1y", "1 year"],
  ["all", "All time"],
] as const;
type Range = (typeof RANGES)[number][0];
const DAYS: Record<Range, number> = { "3m": 91, "1y": 365, all: Infinity };

/** What was chosen last, for as long as the app is open. */
let range: Range = "1y";

/** The period that is shown: when it starts, and the control to choose it. */
export function useRange(): { from: number; choice: ComponentChildren } {
  const [value, setValue] = useState(range);
  const choose = (to: Range) => setValue((range = to));
  return { from: Date.now() - DAYS[value] * DAY, choice: <Choice label="Period" options={RANGES} value={value} onChange={choose} /> };
}

export function Field(props: { label: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      {props.children}
    </label>
  );
}

/** What was typed in the filters, by the list they are for. */
const filters = new Map<string, string>();

export interface Group<T> {
  title?: string;
  items: T[];
}

/** A list with a filter. Arrow keys walk through the rows and open them as they go. */
export function FilterList<T extends { id: string }>(props: {
  title: string;
  action?: ComponentChildren;
  filter: string;
  groups: Group<T>[];
  /** What the filter looks in. */
  text: (item: T) => string;
  row: (item: T) => ComponentChildren;
  /** What to say if there is nothing at all, and if the filter leaves nothing. */
  empty: string;
  none: string;
  /** The id of what's open next to the list. */
  selected: string | undefined;
}) {
  const [filter, setFilter] = useState(filters.get(props.title) ?? "");
  const list = useRef<HTMLElement>(null);
  useEffect(() => list.current!.querySelector(".row[aria-current]")?.scrollIntoView({ block: "nearest" }), [props.selected]);
  const q = filter.trim().toLowerCase();
  const groups = props.groups.map((g) => ({ ...g, items: g.items.filter((it) => props.text(it).toLowerCase().includes(q)) })).filter((g) => g.items.length > 0);
  const onKeyDown = (e: TargetedKeyboardEvent<HTMLElement>) => {
    const dir = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const row = dir && (e.target as Element).closest(".row");
    if (!row) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>("a.row")];
    const next = rows[rows.indexOf(row as HTMLAnchorElement) + dir];
    if (!next) return;
    e.preventDefault();
    next.focus();
    navigate(next.getAttribute("href")!, { replace: true });
  };
  return (
    <section ref={list} class="list" aria-label={props.title} onKeyDown={onKeyDown}>
      <div class="list-head">
        <div class="section-head">
          <h1>{props.title}</h1>
          {props.action}
        </div>
        <input
          class="filter"
          type="search"
          placeholder={props.filter}
          aria-label={props.filter}
          autocomplete="off"
          value={filter}
          onInput={(e) => {
            filters.set(props.title, e.currentTarget.value);
            setFilter(e.currentTarget.value);
          }}
        />
      </div>
      {groups.map((g) => (
        <div key={g.title} class="group">
          {g.title && (
            <h2>
              {g.title}
              <span>{g.items.length}</span>
            </h2>
          )}
          {g.items.map(props.row)}
        </div>
      ))}
      {groups.length === 0 && <p class="none quiet">{props.groups.some((g) => g.items.length > 0) ? props.none : props.empty}</p>}
    </section>
  );
}

/** Names to choose from in a field. */
export function ExerciseNames({ id }: { id: string }) {
  const { log } = useApp();
  const names = [...allExercises(log).map((e) => e.name), ...DEFAULT_EXERCISES.filter((n) => !log.get("exercise", exerciseId(n)))];
  return (
    <datalist id={id}>
      {names.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}
