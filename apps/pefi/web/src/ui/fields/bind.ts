// Binds fields to a stored row: each shows one of the row's fields and writes
// only that one when it changes, which is what lets two people change
// different fields of the same thing.
import { useMemo, useRef } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import type { Kind } from "../../model/book.ts";
import { useBook } from "../../model/useBook.ts";
import type { Types, TypeName } from "../../schema.gen.ts";
import { useStore } from "../context.tsx";
import type { EventDateProps } from "./Dates.tsx";
import type { RecurrenceProps } from "./Pattern.tsx";

/** What a field gets from a row. Spread it into the field: `<TextField label="Name" {...f.field("name")} maxLength={…} />`. */
export interface Bound<V> {
  value: V;
  onSave: (value: V) => void;
  disabled: boolean;
  onStart: () => void;
}

/** The names of the fields of a type whose value is a V. */
type Named<T extends TypeName, V> = { [K in keyof Types[T]]: Types[T][K] extends V ? K : never }[keyof Types[T]] & string;

export interface Fields<T extends TypeName> {
  /** Whether the user may change the row. Fields are read-only otherwise. */
  can: boolean;
  /** One field of the row. */
  field: <K extends keyof Types[T] & string>(name: K) => Bound<Types[T][K]>;
  /**
   * A date that is days after the Event's date while the row is in an Event,
   * for EventDateField. Its partner is the field with Offset after its name,
   * or `offset` for `date`.
   */
  day: (name: Named<T, string>) => Pick<EventDateProps, "date" | "offset" | "event" | "onSave" | "disabled">;
  /** The recurrence of a transfer or a salary with its onceOffset, for RecurrenceField. */
  recurrence: () => Pick<RecurrenceProps, "recurrence" | "onceOffset" | "event" | "onSave" | "disabled">;
  /** Writes several fields at once, as one edit. Name only those that change. */
  save: (fields: Partial<Types[T]>) => void;
}

/** The name of the field that has a date as days after an Event's date. */
export const offsetOf = (name: string): string => (name === "date" ? "offset" : `${name}Offset`);

/**
 * The fields of a row, for the kit's components. Each writes through the
 * store at once, and only itself. For someone who may only look, they are all
 * read-only.
 */
export function useFields<T extends TypeName>(row: Row<T>): Fields<T> {
  const store = useStore();
  const book = useBook();
  // What the row was when someone started typing in a field. Text that two people change is merged from there.
  const seen = useRef(new Map<string, Row<T>>());
  const current = useRef(row);
  current.current = row;
  const can = store.can("editor", row.scope);
  return useMemo(() => {
    const values = row as unknown as Record<string, unknown>;
    const save = (fields: Partial<Types[T]>) => {
      const names = Object.keys(fields);
      const from = names.length === 1 ? seen.current.get(names[0]!) : undefined;
      for (const name of names) seen.current.delete(name);
      store.update(from ?? current.current, fields);
    };
    const eventId = values["event"];
    const event = typeof eventId === "string" ? book?.event.find((e) => e.id === eventId) : undefined;
    return {
      can,
      save,
      field: (name) => ({
        value: row[name],
        disabled: !can,
        onStart: () => void seen.current.set(name, current.current),
        onSave: (value) => save({ [name]: value } as unknown as Partial<Types[T]>),
      }),
      day: (name) => ({
        date: values[name] as string,
        offset: (values[offsetOf(name)] as number | null | undefined) ?? null,
        event,
        disabled: !can,
        onSave: (dated) => {
          const fields: Record<string, unknown> = {};
          if (dated.date !== values[name]) fields[name] = dated.date;
          if (dated.offset !== (values[offsetOf(name)] ?? null)) fields[offsetOf(name)] = dated.offset;
          if (Object.keys(fields).length > 0) save(fields as Partial<Types[T]>);
        },
      }),
      recurrence: () => ({
        recurrence: values["recurrence"] as string,
        onceOffset: (values["onceOffset"] as number | null | undefined) ?? null,
        event,
        disabled: !can,
        onSave: (fields) => save(fields as Partial<Types[T]>),
      }),
    };
  }, [row, can, store, book]);
}

/** The Event a row is in, if it is in one that is there. */
export function eventOf(events: readonly Row<"event">[], row: { event: string | null }): Row<"event"> | undefined {
  return row.event === null ? undefined : events.find((e) => e.id === row.event);
}

export type { Kind };
