// The dated parts of a Salary or a Bill: its amounts, its Ends and the rest,
// each kind a list that opens to its fields, with a sheet that makes a new
// one. The sheet and the list have the same fields: in the sheet they hold a
// draft, which is stored when it is added, and in the list a stored row.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf } from "../../../calc/day.ts";
import type { Household } from "../../../calc/plans/index.ts";
import type { Book } from "../../../model/book.ts";
import { defaults, type Types } from "../../../schema.gen.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo, make, movedDates, moving } from "../../../ui/edit.ts";
import { DatedParts, EventDateField, EventPicker, NewSheet, eventOf, shownDay, useDraft, useFields, type Dated, type Draft, type Fields } from "../../../ui/fields/index.ts";
import { eventError } from "./checks.ts";
import { type Days, type PartType, dateFields, daysOf, placedDays } from "./days.ts";

/** The fields of a part, bound to a stored row or to a draft. */
export type Bind<T extends PartType> = Pick<Fields<T>, "can" | "field" | "day">;

/** What a part belongs to. */
type Parent = Row<"salary"> | Row<"bill">;

/** One kind of part: what it is called, what a new one starts as, what its line says, and its own fields. */
export interface PartKind<T extends PartType> {
  type: T;
  /** "Amounts", which names the list. */
  label: string;
  /** "amount", for "Add an amount" and "The amount is deleted". */
  one: string;
  /** "an amount". */
  a: string;
  /** What is said while there are none. */
  empty: string;
  /** What the first day is called in its field, and the last, if it has one. */
  from: string;
  until?: { label: string; hint: string; optional: boolean };
  /** What a new one starts as, besides what it belongs to, its Event and its first day: usually what the latest one has. */
  blank: (latest: Row<T> | undefined) => Partial<Types[T]>;
  /** What a line says of it, after its days. */
  summary: (row: Row<T>, book: Book) => ComponentChildren;
  /** Why its days can't be saved, by the field that is wrong. */
  wrong: (days: Days) => { start?: string | undefined; end?: string | undefined };
  /** The fields besides its days and its Event. */
  fields: (f: Bind<T>, values: Types[T], book: Book) => ComponentChildren;
}

/** The name of the field that says what a part belongs to. */
const ownerOf = (type: PartType): "salary" | "bill" => (type === "billAmount" || type === "billEnd" ? "bill" : "salary");

/** The name of the field that has a date as days after an Event's date, as the kit's. */
const offsetOf = (name: string): string => (name === "date" ? "offset" : `${name}Offset`);

/** The fields of a draft, as useFields gives them for a stored row. */
function draftFields<T extends PartType>(draft: Draft<Types[T]>, event: Row<"event"> | undefined): Bind<T> {
  const values = () => draft.values as unknown as Record<string, unknown>;
  return {
    can: true,
    field: (name) => ({ value: draft.values[name], disabled: false, onStart: () => {}, onSave: (value) => draft.set({ [name]: value } as unknown as Partial<Types[T]>) }),
    day: (name) => ({
      date: values()[name] as string,
      offset: (values()[offsetOf(name)] as number | null) ?? null,
      event,
      disabled: false,
      onSave: (dated) => draft.set({ [name]: dated.date, [offsetOf(name)]: dated.offset } as unknown as Partial<Types[T]>),
    }),
  };
}

/** The fields that every part has, whatever it holds: its days, its own fields, and its Event. */
function PartFields<T extends PartType>(props: { kind: PartKind<T>; f: Bind<T>; values: Types[T]; book: Book; onEvent: (id: string | null) => void }) {
  const { kind, f, values, book } = props;
  const event = eventOf(book.event, values as { event: string | null });
  const names = dateFields(kind.type);
  const days = daysOf(book, kind.type, values);
  const day = f.day as (name: string) => ReturnType<Bind<T>["day"]>;
  const at = (dated: Dated) => shownDay(dated, event);
  return (
    <>
      <EventDateField label={kind.from} {...day(names.first[0])} check={(dated) => kind.wrong({ ...days, start: at(dated) }).start} />
      {names.end && kind.until && (
        <EventDateField
          label={kind.until.label}
          {...day(names.end[0])}
          optional={kind.until.optional}
          check={(dated) => (dated.date === "" && dated.offset === null ? undefined : kind.wrong({ ...days, end: at(dated) }).end)}
          hint={kind.until.hint}
        />
      )}
      {kind.fields(f, values, book)}
      <EventPicker
        label="Event"
        value={(values as { event: string | null }).event}
        disabled={!f.can}
        check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
        onSave={props.onEvent}
        hint="In an Event, it counts only if the Event happens, on days counted from the Event’s date."
      />
    </>
  );
}

function Stored<T extends PartType>({ kind, row, book }: { kind: PartKind<T>; row: Row<T>; book: Book }) {
  const { store } = useApp();
  const f = useFields(row);
  // As pefigo's form: a part that changes Event keeps the days it applies on.
  const move = (id: string | null) => make(store, moving(book, row as Row<PartType>, book.event.find((e) => e.id === id)));
  return <PartFields kind={kind} f={f} values={row} book={book} onEvent={move} />;
}

function NewPart<T extends PartType>(props: { kind: PartKind<T>; parent: Parent; latest: Row<T> | undefined; household: Household; onClose: () => void; onCreated: (id: string) => void }) {
  const { kind, parent, household } = props;
  const { book } = household;
  const { store } = useApp();
  const names = dateFields(kind.type);
  // As pefigo's empty row: in its parent's Event, on the Event's own date. Outside one, from today.
  const first = parent.event === null ? { [names.first[0]]: dateOf(household.today) } : { [names.first[1]]: 0 };
  const draft = useDraft<Types[T]>({ ...defaults[kind.type], ...props.kind.blank(props.latest), [ownerOf(kind.type)]: parent.id, event: parent.event, ...first } as Types[T]);
  const values = draft.values;
  const event = eventOf(book.event, values as { event: string | null });
  const days = daysOf(book, kind.type, values);
  const wrong = kind.wrong(days);
  const move = (id: string | null) => {
    const row = { ...values, id: "", type: kind.type, scope: parent.scope } as unknown as Row<PartType>;
    draft.set(movedDates(row, event, book.event.find((e) => e.id === id)) as Partial<Types[T]>);
  };
  const create = () => {
    props.onCreated(store.create(kind.type, parent.scope, { ...draft.values, createdAt: Date.now() }));
  };
  return (
    <NewSheet title={`New ${kind.one}`} action={`Add the ${kind.one}`} ready={wrong.start === undefined && wrong.end === undefined} onCreate={create} onClose={props.onClose}>
      <PartFields kind={kind} f={draftFields(draft, event)} values={values} book={book} onEvent={move} />
    </NewSheet>
  );
}

/**
 * One kind of part of a Salary or a Bill, as a list in the order of their
 * days, with the one that applies today marked.
 */
export function Parts<T extends PartType>(props: { kind: PartKind<T>; parent: Parent; rows: readonly Row<T>[]; household: Household; can: boolean; hint?: string }) {
  const { kind, parent, rows, household, can } = props;
  const { book } = household;
  const app = useApp();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const hasEnd = dateFields(kind.type).end !== undefined;
  const days = (row: Row<T>) => placedDays(book, row as Row<PartType>);
  const byDay = [...rows].sort((a, b) => (days(a).start ?? -Infinity) - (days(b).start ?? -Infinity) || (a.id < b.id ? -1 : 1));
  return (
    <section class="card parts" aria-label={kind.label}>
      <h2>{kind.label}</h2>
      {props.hint && <p class="hint parts-hint">{props.hint}</p>}
      <DatedParts
        label={kind.label}
        rows={rows}
        fresh={fresh}
        disabled={!can}
        today={household.today}
        empty={kind.empty}
        start={(row) => days(row).start}
        {...(hasEnd && { end: (row: Row<T>) => days(row).end })}
        // The Baseline leaves out what is in an Event that isn't planned.
        onlyIf={(row) => {
          const event = eventOf(book.event, row as unknown as { event: string | null });
          return event?.unplanned ? event.name || "its Event" : undefined;
        }}
        summary={(row) => kind.summary(row, book)}
        add={{ label: `Add ${kind.a}`, run: () => setAdding(true) }}
        deleteLabel={`Delete this ${kind.one}`}
        onDelete={(row) => deleteWithUndo(app, book, row, `The ${kind.one}`)}
      >
        {(row) => <Stored kind={kind} row={row} book={book} />}
      </DatedParts>
      {adding && can && (
        <NewPart
          kind={kind}
          parent={parent}
          latest={byDay.at(-1)}
          household={household}
          onClose={() => setAdding(false)}
          onCreated={(id) => {
            setFresh(id);
            setAdding(false);
          }}
        />
      )}
    </section>
  );
}
