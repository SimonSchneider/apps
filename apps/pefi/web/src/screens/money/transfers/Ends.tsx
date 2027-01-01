// A Transfer Template's Ends: the days it may end on, each in an Event or in
// none. It applies up to the earliest of those whose Event happens, so an
// Event can end a transfer that is outside it (pefigo's ADR 0010).
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo, make, moving } from "../../../ui/edit.ts";
import { EditList, EventDateField, EventPicker, NewSheet, eventOf, shownDay, useDraft, useFields, type Dated } from "../../../ui/fields/index.ts";
import { shortDate } from "../../../ui/format.ts";
import { endError, eventError } from "./checks.ts";

/** The day an End is on with its Event where it is now. */
const dayOfEnd = (book: Book, end: Row<"transferEnd">) => shownDay({ date: end.date, offset: end.offset }, eventOf(book.event, end));

/** The Ends of a transfer by day and id, as pefigo lists them. Those without a day come last. */
export function endsOf(book: Book, transferId: string): Row<"transferEnd">[] {
  return book.transferEnd
    .filter((end) => end.transfer === transferId)
    .sort((a, b) => (dayOfEnd(book, a) ?? Infinity) - (dayOfEnd(book, b) ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * `ends` is the first day the transfer no longer applies as the calculations
 * have it: the earliest End that counts. `leftOut` is the Event the transfer
 * itself waits for, whose Ends count for it too.
 */
export function Ends({ book, transfer, can, ends, leftOut }: { book: Book; transfer: Row<"transfer">; can: boolean; ends: string | null; leftOut: string | null }) {
  const app = useApp();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const rows = endsOf(book, transfer.id);
  /** The name of the Event an End waits for, when the Baseline leaves that Event out. */
  const waitsFor = (end: Row<"transferEnd">): string | undefined => {
    const event = eventOf(book.event, end);
    return event?.unplanned && event.id !== leftOut ? event.name || "its Event" : undefined;
  };
  const counting = rows.find((end) => {
    const day = dayOfEnd(book, end);
    return waitsFor(end) === undefined && day !== undefined && dateOf(day) === ends;
  });
  return (
    <>
      <EditList
        label="Ends"
        rows={rows}
        fresh={fresh}
        disabled={!can}
        empty="No End: it goes on."
        summary={(end) => {
          const day = dayOfEnd(book, end);
          const event = eventOf(book.event, end);
          return (
            <>
              {event && <small>In {event.name || "an Event"}</small>}
              {day === undefined ? "No date" : `Ends ${shortDate(dateOf(day))}`}
            </>
          );
        }}
        note={(end) => {
          const event = waitsFor(end);
          if (event !== undefined) return <span class="mark left-out">Only if {event} happens</span>;
          return end === counting ? <span class="mark now">Ends it</span> : <span class="mark">After another</span>;
        }}
        add={{ label: "Add an End", run: () => setAdding(true) }}
        deleteLabel="Delete this End"
        onDelete={(end) => deleteWithUndo(app, book, end, "The End")}
      >
        {(end) => <EndFields book={book} end={end} />}
      </EditList>
      {adding && can && (
        <NewEnd
          book={book}
          transfer={transfer}
          onClose={() => setAdding(false)}
          onCreate={(id) => {
            setFresh(id);
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function EndFields({ book, end }: { book: Book; end: Row<"transferEnd"> }) {
  const { store } = useApp();
  const f = useFields(end);
  const event = eventOf(book.event, end);
  return (
    <>
      <EventDateField label="End Date" {...f.day("date")} check={(dated) => endError(shownDay(dated, event))} hint="The first day the transfer no longer applies." />
      <EventPicker
        label="Event"
        value={end.event}
        disabled={!f.can}
        check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
        onSave={(id) => make(store, moving(book, end, book.event.find((e) => e.id === id)))}
        hint="In an Event, this End counts only if the Event happens, whatever Event the transfer is in."
      />
    </>
  );
}

/** A new End is made once it has its day: until then nothing ends. In an Event, no day typed is the Event's own. */
function NewEnd({ book, transfer, onClose, onCreate }: { book: Book; transfer: Row<"transfer">; onClose: () => void; onCreate: (id: string) => void }) {
  const { store } = useApp();
  // pefigo's PartEventID: a new End is in the transfer's Event, unless its form picks another.
  const inEvent = eventOf(book.event, transfer);
  const draft = useDraft<Dated & { event: string | null }>({ date: "", offset: inEvent ? 0 : null, event: inEvent?.id ?? null });
  const v = draft.values;
  const event = book.event.find((e) => e.id === v.event);
  const wrong = endError(shownDay(v, event)) ?? eventError(v.event, (id) => book.event.some((e) => e.id === id));
  return (
    <NewSheet title="New End" action="Add the End" ready={wrong === undefined} onClose={onClose} onCreate={() => onCreate(store.create("transferEnd", transfer.scope, { transfer: transfer.id, date: v.date, offset: v.offset, event: v.event, createdAt: Date.now() }))}>
      <EventPicker label="Event" value={v.event} onSave={(id) => draft.set({ event: id, date: "", offset: id === null ? null : 0 })} hint="An Event can end a transfer that isn’t in it." />
      {/* No check from outside: the sheet opens without a day, which is nothing to complain about yet. */}
      <EventDateField label="End Date" date={v.date} offset={v.offset} event={event} onSave={(dated) => draft.set(dated)} hint="The first day the transfer no longer applies." />
    </NewSheet>
  );
}
