// One Event: its name, its date and whether it is planned, and everything
// that is in it, by kind, on the days it comes out at.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { goBack, Link, match, usePath } from "platform/ui/router.tsx";
import { dateOf, dayOf } from "../../../calc/day.ts";
import type { Household } from "../../../calc/plans/index.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { maxLength } from "../../../schema.ts";
import { useApp } from "../../../ui/context.tsx";
import { makeWithUndo } from "../../../ui/edit.ts";
import { DateField, Switch, TextField, useFields } from "../../../ui/fields/index.ts";
import { fromToday, longDate } from "../../../ui/format.ts";
import { Card, Screen, count } from "../../../ui/widgets.tsx";
import { dateError } from "./checks.ts";
import { DeleteEvent } from "./Delete.tsx";
import { Entries } from "./Entries.tsx";
import { datesIn, entriesIn, groupsOf } from "./entries.ts";
import { deleting, movingTo } from "./steps.ts";
import { WouldDo } from "./WouldDo.tsx";

const FUTURE = "/future";

export function EventPage(_: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const id = match("/future/events/:id", usePath())?.["id"];
  if (!h) return null;
  const event = h.book.event.find((e) => e.id === id);
  if (!event) {
    return (
      <Screen title="Event" back={FUTURE}>
        <div class="empty">
          <p>This Event isn’t here. It may have been deleted.</p>
          <Link href={FUTURE} class="button">
            Every Event
          </Link>
        </div>
      </Screen>
    );
  }
  return <Page household={h} event={event} />;
}

/** "30 days later", "1 day earlier". */
function movedSaid(from: string, to: string): string | undefined {
  if (dateError(from) !== undefined || dateError(to) !== undefined) return undefined;
  const days = dayOf(to) - dayOf(from);
  return `${count(Math.abs(days), "day")} ${days < 0 ? "earlier" : "later"}`;
}

function Page({ household, event }: { household: Household; event: Row<"event"> }) {
  const { book } = household;
  const app = useApp();
  const f = useFields(event);
  const [deleting_, setDeleting] = useState(false);
  const entries = entriesIn(book, event);
  const groups = groupsOf(book, event);
  const moves = datesIn(entries);
  const name = event.name || "The Event";
  const today = dateOf(household.today);
  const dated = dateError(event.date) === undefined;
  const withIt = moves.dates === 0 ? "" : `, with ${count(moves.dates, "date")} of ${count(moves.entries, "entry", "entries")}`;
  const move = (date: string) => {
    const by = movedSaid(event.date, date);
    // One change: everything in the Event is days after its date.
    makeWithUndo(app, movingTo(event, date), by ? `${name} is ${by}${withIt}` : `${name} is moved${withIt}`);
  };
  const remove = () => {
    // An empty Event has nothing to ask about.
    if (entries.length > 0) return setDeleting(true);
    makeWithUndo(app, deleting(book, event), `${name} is deleted`);
    goBack(FUTURE);
  };
  return (
    <Screen title={event.name || "Event"} back={FUTURE} roomy>
      <div class="event-page">
        <div class="event-main">
          <section class="card event-when" aria-label="When">
            <h2>{event.unplanned ? "Unplanned" : "Planned"}</h2>
            <p class="figure">{dated ? longDate(event.date) : "No date"}</p>
            <p class="hint">
              {dated && `${fromToday(today, event.date)} · `}
              {event.unplanned ? "Left out of the Baseline: nothing in it counts until it is planned." : "In the Baseline: what is in it counts everywhere."}
            </p>
            {event.unplanned && <WouldDo event={event} />}
          </section>
          <section class="card" aria-label="What it adds">
            <h2>What it adds</h2>
            <Entries book={book} event={event} groups={groups} can={f.can} />
            {f.can && <NewIn household={household} event={event} />}
          </section>
        </div>
        <div class="event-side">
          <Card title="About">
            <TextField label="Name" {...f.field("name")} maxLength={maxLength.event.name} required />
            <DateField
              label="Date"
              {...f.field("date")}
              check={dateError}
              onSave={move}
              hint={moves.dates === 0 ? "Everything in the Event is dated from this day." : `Moving it moves every date in it: ${count(moves.dates, "date")} of ${count(moves.entries, "entry", "entries")}.`}
            />
            <Switch
              label="Planned"
              {...f.field("unplanned")}
              inverted
              hint="A planned Event is in the Baseline. One that isn’t is left out of every number until it is planned."
            />
          </Card>
          {f.can && (
            <section class="card" aria-label="More">
              <button type="button" class="danger wide" onClick={remove}>
                Delete the Event
              </button>
            </section>
          )}
        </div>
      </div>
      {deleting_ && <DeleteEvent book={book} event={event} entries={entries.length} onClose={() => setDeleting(false)} onDeleted={() => goBack(FUTURE)} />}
    </Screen>
  );
}

/**
 * The ways to something new in the Event: the other screens' forms for a new
 * thing take the Event with them. A Bill needs a Bill account to be in, which
 * its form asks for.
 */
function NewIn({ household, event }: { household: Household; event: Row<"event"> }) {
  const inEvent = `?event=${encodeURIComponent(event.id)}`;
  return (
    <div class="event-new">
      <h3>Add to this Event</h3>
      <div class="event-new-links">
        <Link href={`/money/transfers/new${inEvent}`} class="button">
          A transfer
        </Link>
        <Link href={`/money/salaries/new${inEvent}`} class="button">
          A salary
        </Link>
        {household.book.billAccount.length > 0 && (
          <Link href={`/money/bills/item/new${inEvent}`} class="button">
            A bill
          </Link>
        )}
        <Link href={`/balances/accounts/new${inEvent}`} class="button">
          An account
        </Link>
      </div>
      <p class="hint">
        A growth model, an End, an amount of a salary or a bill, an adjustment, parental leave, an investment round and a share change are added on the page of what they belong to, with the Event chosen there. Something that exists
        joins from the Event field on its own page.
      </p>
    </div>
  );
}
