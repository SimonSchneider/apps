// A Startup Share account's investment rounds: what the company was valued at,
// in how many shares, and the money that came in. The latest one on or before
// a day values the shares, and of several on one day the one saved last.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today as todayIs } from "../../../calc/day.ts";
import { afterRound } from "../../../calc/plans/index.ts";
import type { Book } from "../../../model/book.ts";
import { useApp, useCurrency } from "../../../ui/context.tsx";
import { deleteWithUndo, make } from "../../../ui/edit.ts";
import { AmountField, EditList, EventDateField, EventPicker, NewSheet, NumberField, eventOf, shownDay, useDraft, useFields, type Dated } from "../../../ui/fields/index.ts";
import { amount, shortDate } from "../../../ui/format.ts";
import { takingOut } from "../../future/events/steps.ts";
import { eventError } from "../checks.ts";
import { dateError } from "./checks.ts";
import { Mark, leftOutBy } from "./Mark.tsx";
import { price, shares } from "./said.ts";
import { dayOfPart, firstDay, roundsOf } from "./list.ts";

export function Rounds(props: { book: Book; account: Row<"account">; can: boolean; valuing: string | undefined }) {
  const { book, account, can } = props;
  const app = useApp();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const today = todayIs();
  return (
    <>
      <EditList
        label="Investment rounds"
        rows={roundsOf(book, account.id)}
        fresh={fresh}
        disabled={!can}
        empty="No round yet. Until one values the company, the shares count as nothing."
        summary={(round) => {
          const after = afterRound(round);
          return (
            <>
              <small>{shortDate(dateOf(dayOfPart(book, round)))}</small>
              <span class="share-part">{after.values ? `${price(book, after.pricePerShare)} a share` : "No price a share"}</span>
              <small class="share-part">{amount(after.valuation, book.economy.currency || undefined)} after it</small>
            </>
          );
        }}
        note={(round) => {
          const only = leftOutBy(book, account, round);
          if (only !== undefined) return <Mark kind="left-out">Only if {only} happens</Mark>;
          if (!afterRound(round).values) return <Mark>Values nothing</Mark>;
          if (round.id === props.valuing) return <Mark kind="now">Values it today</Mark>;
          return <Mark>{dayOfPart(book, round) > today ? "Later" : "Earlier"}</Mark>;
        }}
        add={{ label: "Add a round", run: () => setAdding(true) }}
        deleteLabel="Delete this round"
        onDelete={(round) => deleteWithUndo(app, book, round, "The investment round")}
      >
        {(round) => <RoundFields book={book} round={round} />}
      </EditList>
      {adding && (
        <NewRound
          book={book}
          account={account}
          onClose={() => setAdding(false)}
          onCreate={(fields) => {
            const now = Date.now();
            // savedAt is the time of every save, from the first: it decides between rounds of one day.
            setFresh(app.store.create("round", account.scope, { account: account.id, ...fields, savedAt: now, createdAt: now }));
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function RoundFields({ book, round }: { book: Book; round: Row<"round"> }) {
  const currency = useCurrency();
  const { store } = useApp();
  const f = useFields(round);
  const event = eventOf(book.event, round);
  const date = f.day("date");
  const after = afterRound(round);
  /** Saves fields of the round with the time of the save, which is what pefigo's updated_at was. */
  const saved = (fields: Partial<Row<"round">>) => f.save({ ...fields, savedAt: Date.now() });
  const number = (name: "valuation" | "shares" | "investment") => ({ ...f.field(name), onSave: (value: number | null) => saved({ [name]: value }) });
  return (
    <>
      <EventDateField
        label="Date"
        {...date}
        onSave={(dated: Dated) => saved({ ...(dated.date !== round.date ? { date: dated.date } : {}), ...(dated.offset !== round.offset ? { offset: dated.offset } : {}) })}
        check={(dated) => dateError(shownDay(dated, event))}
      />
      <AmountField label="Valuation before the round" {...number("valuation")} hint="What the whole company was valued at, before the investment." />
      <NumberField label="Shares before the round" {...number("shares")} unit="shares" hint="Every share of the company, before new ones were issued." />
      <AmountField
        label="Investment"
        {...number("investment")}
        hint={after.values ? `After it the company is valued at ${amount(after.valuation, currency)} in ${shares(after.shares)}, ${price(book, after.pricePerShare)} each.` : "A round without shares or without a valuation values nothing."}
      />
      <EventPicker
        label="Event"
        value={round.event}
        disabled={!f.can}
        check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
        // A round that joins or leaves an Event counts as saved then.
        onSave={(id) => make(store, takingOut(book, round, book.event.find((e) => e.id === id), Date.now()))}
        hint="In an Event, the round is there only if the Event happens, on a day counted from the Event’s date."
      />
    </>
  );
}

interface NewFields {
  date: string;
  offset: number | null;
  event: string | null;
  valuation: number | null;
  shares: number | null;
  investment: number | null;
}

function NewRound(props: { book: Book; account: Row<"account">; onClose: () => void; onCreate: (fields: NewFields) => void }) {
  const { book } = props;
  const draft = useDraft<NewFields>({ ...firstDay(book, props.account.event), valuation: null, shares: null, investment: null });
  const { date, offset, event: eventId } = draft.values;
  const event = book.event.find((e) => e.id === eventId);
  return (
    <NewSheet
      title="New investment round"
      action="Add the round"
      ready={dateError(shownDay({ date, offset }, event)) === undefined}
      onClose={props.onClose}
      onCreate={() => props.onCreate(draft.values)}
    >
      <EventPicker label="Event" value={eventId} onSave={(id) => draft.set(firstDay(book, id))} />
      <EventDateField label="Date" date={date} offset={offset} event={event} onSave={(dated) => draft.set(dated)} check={(dated) => dateError(shownDay(dated, event))} />
      <AmountField label="Valuation before the round" {...draft.field("valuation")} />
      <NumberField label="Shares before the round" {...draft.field("shares")} unit="shares" />
      <AmountField label="Investment" {...draft.field("investment")} />
    </NewSheet>
  );
}
