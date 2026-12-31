// Deleting an Event. pefigo asks on a page of its own, and deletes what is in
// the Event with it. Here there are two ways, both undone with one Undo:
// with what is in it, or keeping that in the Baseline.
import type { Row } from "platform/sync/store.ts";
import type { Book } from "../../../model/book.ts";
import { useApp } from "../../../ui/context.tsx";
import { alsoRemoved, makeWithUndo } from "../../../ui/edit.ts";
import { Sheet, count } from "../../../ui/widgets.tsx";
import { deleting, keeping, keepingRefusal } from "./steps.ts";

/** What deleting an Event with what is in it takes along, in words. Nothing for an empty Event. */
export function goesWith(book: Book, event: Row<"event">): string {
  return alsoRemoved(deleting(book, event), [event]);
}

export function DeleteEvent({ book, event, entries, onClose, onDeleted }: { book: Book; event: Row<"event">; entries: number; onClose: () => void; onDeleted: () => void }) {
  const app = useApp();
  const name = event.name || "The Event";
  const also = goesWith(book, event);
  const refused = keepingRefusal(book, event);
  const remove = () => {
    makeWithUndo(app, deleting(book, event), `${name} is deleted${also ? `, with ${also}` : ""}`);
    onDeleted();
  };
  const keep = () => {
    makeWithUndo(app, keeping(book, event, Date.now()), `${name} is deleted. ${entries === 1 ? "What was in it is" : `Its ${entries} entries are`} in the Baseline now`);
    onDeleted();
  };
  return (
    <Sheet title={`Delete ${event.name || "the Event"}`} onClose={onClose}>
      <p class="lead">It has {count(entries, "entry", "entries")}. Either way can be undone.</p>
      <ul class="choices" aria-label="How to delete it">
        <li>
          <button type="button" class="choice danger" onClick={remove}>
            <span>
              Delete what is in it too
              <small>Deletes {also}.</small>
            </span>
          </button>
        </li>
        <li>
          <button type="button" class="choice" disabled={refused !== undefined} onClick={keep}>
            <span>
              Keep what is in it
              <small>{refused ?? "It joins the Baseline on the days it applies on now, and counts whatever happens."}</small>
            </span>
          </button>
        </li>
      </ul>
    </Sheet>
  );
}
