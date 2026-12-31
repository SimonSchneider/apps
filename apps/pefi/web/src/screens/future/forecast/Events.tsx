// A forecast with other dates for Events: for this view only, each Event can
// be moved, left out, or counted though it isn't planned. Nothing stored
// changes.
import type { Book } from "../../../model/book.ts";
import { ChoiceField, DateField } from "../../../ui/fields/index.ts";
import { shortDate } from "../../../ui/format.ts";
import { type Placing, type View, placed, placingOf } from "./address.ts";

export function Events({ book, view, changed, onChange }: { book: Book; view: View; /** Whether any Event is placed otherwise than stored. */ changed: boolean; onChange: (view: View) => void }) {
  const events = [...book.event].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  if (events.length === 0) return null;
  return (
    <section class="card forecast-events" aria-label="Events in this view">
      <h2>Events in this view</h2>
      <p class="hint">Move an Event or leave it out, and see what that does. It is for this view only: your plans stay as they are.</p>
      {events.map((event) => {
        const placing = placingOf(view, event.id);
        const name = event.name || "No name";
        const on = event.date === "" ? "without a date" : `on ${shortDate(event.date)}`;
        const options: { value: Placing["how"]; name: string }[] = [
          { value: "stored", name: event.unplanned ? "Left out, as it isn’t planned" : `As planned, ${on}` },
          event.unplanned ? { value: "in", name: `Counted, ${on}` } : { value: "out", name: "Left out" },
          { value: "at", name: "On another date" },
        ];
        return (
          <div key={event.id} class="forecast-event">
            <ChoiceField
              label={name}
              value={placing.how}
              options={options}
              check={(how) => (how === "in" && event.date === "" ? "It has no date to count it on. Choose another date." : undefined)}
              onSave={(how) => onChange(placed(view, event.id, how === "at" ? { how, date: event.date } : { how }))}
            />
            {placing.how === "at" && <DateField label={`${name}, in this view on`} value={placing.date} onSave={(date) => onChange(placed(view, event.id, { how: "at", date }))} />}
          </div>
        );
      })}
      {changed && (
        <button type="button" class="text-button" onClick={() => onChange({ ...view, with: [], without: [], at: {} })}>
          Back to the plans as they are
        </button>
      )}
    </section>
  );
}
