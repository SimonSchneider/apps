// A list of things that are edited in place: each is a line that says what it
// is, and opens to its fields, which save by themselves. DatedParts is the same
// for the parts of something that each apply from a day on, such as a salary's
// amounts: in the order of their days, with the one that applies today marked,
// and those that the Baseline leaves out marked as such.
import type { ComponentChildren } from "preact";
import { useEffect, useId, useState } from "preact/hooks";
import { dateOf, today as deviceToday, type Day } from "../../calc/day.ts";
import { shortDate } from "../format.ts";
import { Icon } from "../widgets.tsx";

export interface EditListProps<R extends { id: string }> {
  /** Names the list for screen readers. */
  label: string;
  rows: readonly R[];
  /** What a row says while it is closed: its name, or its amount. */
  summary: (row: R) => ComponentChildren;
  /** What stands at the end of the line, such as a count or a mark. */
  note?: (row: R) => ComponentChildren;
  /** The fields of a row, drawn while it is open. */
  children: (row: R) => ComponentChildren;
  /** With it, an open row has a button that deletes it. Offer to undo it: `deleteWithUndo` of ui/edit.ts. */
  onDelete?: ((row: R) => void) | undefined;
  /** What the delete button says. "Delete" if it isn't given. */
  deleteLabel?: string;
  /** The button under the list that adds one. */
  add?: { label: string; run: () => void } | undefined;
  /** The id of a row to open, such as the one that was just made. */
  fresh?: string | undefined;
  /** What is said in place of the list while it is empty. */
  empty?: string;
  /** Leaves out the buttons that add and delete, as for someone who may only look. */
  disabled?: boolean | undefined;
}

export function EditList<R extends { id: string }>(props: EditListProps<R>) {
  const id = useId();
  const [open, setOpen] = useState<string | undefined>(props.fresh);
  useEffect(() => {
    if (props.fresh !== undefined) setOpen(props.fresh);
  }, [props.fresh]);
  return (
    <div class="edit-list">
      {props.rows.length === 0 ? (
        props.empty && <p class="hint edit-empty">{props.empty}</p>
      ) : (
        <ul aria-label={props.label}>
          {props.rows.map((row) => {
            const isOpen = open === row.id;
            return (
              <li key={row.id} class={isOpen ? "open" : undefined}>
                <button type="button" class="edit-row" aria-expanded={isOpen} aria-controls={`${id}-${row.id}`} onClick={() => setOpen(isOpen ? undefined : row.id)}>
                  <span class="edit-summary">{props.summary(row)}</span>
                  {props.note && <span class="edit-note">{props.note(row)}</span>}
                  <Icon name="next" />
                </button>
                {isOpen && (
                  <div class="edit-body" id={`${id}-${row.id}`}>
                    {props.children(row)}
                    {props.onDelete && !props.disabled && (
                      <button type="button" class="danger edit-delete" onClick={() => props.onDelete!(row)}>
                        {props.deleteLabel ?? "Delete"}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {props.add && !props.disabled && (
        <button type="button" class="wide edit-add" onClick={props.add.run}>
          <Icon name="plus" /> {props.add.label}
        </button>
      )}
    </div>
  );
}

export interface DatedPartsProps<R extends { id: string }> extends Omit<EditListProps<R>, "note"> {
  /** The first day a part applies on, or undefined if it has none and so applies since always. */
  start: (row: R) => Day | undefined;
  /** The first day it no longer applies on, for parts that have an end. */
  end?: (row: R) => Day | undefined;
  /** The device's own today if it isn't given. */
  today?: Day;
  /**
   * For a part that the Baseline leaves out, as it belongs to an Event that
   * isn't planned: the name of that Event. Such a part never applies today,
   * whatever its days, and is marked "Only if <Event> happens". Nothing for a
   * part that counts, which every part is without this.
   */
  onlyIf?: (row: R) => string | undefined;
}

/** Which part applies on a day: the one that started last among those that have started and not ended. Later rows win a tie. */
export function applying<R extends { id: string }>(rows: readonly R[], day: Day, start: (row: R) => Day | undefined, end?: (row: R) => Day | undefined): R | undefined {
  let found: R | undefined;
  let from = -Infinity;
  for (const row of rows) {
    const first = start(row) ?? -Infinity;
    const last = end?.(row);
    if (first > day || (last !== undefined && last <= day)) continue;
    if (first >= from) [found, from] = [row, first];
  }
  return found;
}

/** The rows in the order of their days, with those that apply since always first. */
export function byStart<R extends { id: string }>(rows: readonly R[], start: (row: R) => Day | undefined): R[] {
  return [...rows].sort((a, b) => (start(a) ?? -Infinity) - (start(b) ?? -Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The parts of something that each apply from a day on: a salary's amounts, a
 * bill's amounts, an account's growth models, the yearly parameters. Each line
 * has its days before what `summary` says, and the one that applies today is
 * marked: of those that count, see `onlyIf`.
 */
export function DatedParts<R extends { id: string }>(props: DatedPartsProps<R>) {
  const today = props.today ?? deviceToday();
  const rows = byStart(props.rows, props.start);
  const leftOut = (row: R) => props.onlyIf?.(row);
  const now = applying(
    rows.filter((row) => leftOut(row) === undefined),
    today,
    props.start,
    props.end,
  );
  const when = (row: R) => {
    const [first, last] = [props.start(row), props.end?.(row)];
    const from = first === undefined ? "Since always" : `From ${shortDate(dateOf(first))}`;
    return last === undefined ? from : `${first === undefined ? "Until" : `${shortDate(dateOf(first))} to`} ${shortDate(dateOf(last))}`;
  };
  return (
    <EditList
      {...props}
      rows={rows}
      summary={(row) => (
        <>
          <small>{when(row)}</small>
          {props.summary(row)}
        </>
      )}
      note={(row) => {
        const event = leftOut(row);
        if (event !== undefined) return <span class="mark left-out">Only if {event} happens</span>;
        if (row === now) return <span class="mark now">Applies today</span>;
        const first = props.start(row);
        return first !== undefined && first > today ? <span class="mark">Later</span> : <span class="mark past">Earlier</span>;
      }}
    />
  );
}
