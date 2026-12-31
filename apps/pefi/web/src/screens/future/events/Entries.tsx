// What an Event adds, by kind: each entry on the days it comes out at, with
// the way to its own page, where it is edited, and the way out of the Event.
import { useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import type { Row } from "platform/sync/store.ts";
import type { Book } from "../../../model/book.ts";
import { useApp } from "../../../ui/context.tsx";
import { makeWithUndo } from "../../../ui/edit.ts";
import { eventName } from "../../../ui/fields/index.ts";
import { Icon, Sheet } from "../../../ui/widgets.tsx";
import { type Entry, type Group, daysSaid, kindSaid } from "./entries.ts";
import { refusal, takingOut } from "./steps.ts";

export function Entries({ book, event, groups, can }: { book: Book; event: Row<"event">; groups: readonly Group[]; can: boolean }) {
  const [moving, setMoving] = useState<Entry>();
  if (groups.length === 0) return <p class="hint">It adds nothing yet.</p>;
  return (
    <>
      {groups.map((group) => (
        <section key={group.id} class="event-group" aria-label={group.title}>
          <h3>{group.title}</h3>
          <ul class="event-entries">
            {group.entries.map((entry) => (
              <li key={`${entry.kind} ${entry.row.id}`}>
                <Link href={entry.href} class="row-link">
                  <span>
                    {entry.name}
                    <small>{kindSaid(entry)}</small>
                    {entry.start && <small class="event-days">{daysSaid(entry)}</small>}
                  </span>
                  {(!can || !entry.removable) && <Icon name="next" />}
                </Link>
                {can && entry.removable && (
                  <button type="button" class="text-button" aria-label={`Move ${entry.name} out of ${event.name}`} onClick={() => setMoving(entry)}>
                    Move
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {moving && <MoveOut book={book} event={event} entry={moving} onClose={() => setMoving(undefined)} />}
    </>
  );
}

/** Where an entry goes when it leaves the Event: the Baseline, or another Event. It keeps the days it applies on. */
function MoveOut({ book, event, entry, onClose }: { book: Book; event: Row<"event">; entry: Entry; onClose: () => void }) {
  const app = useApp();
  const others = book.event.filter((e) => e.id !== event.id).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name < b.name ? -1 : 1));
  const move = (to: Row<"event"> | undefined) => {
    makeWithUndo(app, takingOut(book, entry.row, to, Date.now()), `${entry.name} is now in ${to ? to.name || "the other Event" : "the Baseline"}`);
    onClose();
  };
  const choice = (to: Row<"event"> | undefined, name: string, text: string) => {
    const why = refusal(book, entry.row, to);
    return (
      <li key={to?.id ?? ""}>
        <button type="button" class="choice" disabled={why !== undefined} onClick={() => move(to)}>
          <span>
            {name}
            <small>{why ?? text}</small>
          </span>
        </button>
      </li>
    );
  };
  return (
    <Sheet title={`Move ${entry.name}`} onClose={onClose}>
      <p class="lead">Out of {event.name || "this Event"}. It keeps the days it applies on now, and no longer moves with this Event.</p>
      <ul class="choices" aria-label="Move to">
        {choice(undefined, "The Baseline", "It counts whatever happens.")}
        {others.map((other) => choice(other, eventName(other), other.unplanned ? "It counts only if that Event is planned, and moves with it." : "It moves with that Event."))}
      </ul>
    </Sheet>
  );
}
