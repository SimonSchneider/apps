// A Startup Share account's share changes: shares bought, or sold when the
// number is below zero, and what all of them cost or brought in.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today as todayIs } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo, make } from "../../../ui/edit.ts";
import { AccountPicker, AmountField, EditList, EventDateField, EventPicker, NewSheet, NumberField, eventOf, shownDay, useDraft, useFields } from "../../../ui/fields/index.ts";
import { shortDate } from "../../../ui/format.ts";
import { takingOut } from "../../future/events/steps.ts";
import { eventError } from "../checks.ts";
import { cashError, dateError, priceError } from "./checks.ts";
import { Mark, leftOutBy } from "./Mark.tsx";
import { changeSaid, changesOf, dayOfPart, firstDay } from "./list.ts";

const cashOnly = (account: Row<"account">) => (other: Row<"account">) => other.id !== account.id && !other.startup;

export function Changes({ book, account, can }: { book: Book; account: Row<"account">; can: boolean }) {
  const app = useApp();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const today = todayIs();
  return (
    <>
      <EditList
        label="Share changes"
        rows={changesOf(book, account.id)}
        fresh={fresh}
        disabled={!can}
        empty="No shares bought or sold yet."
        summary={(change) => (
          <>
            <small>{shortDate(dateOf(dayOfPart(book, change)))}</small>
            {changeSaid(change, book.economy.currency || undefined).map((part) => (
              <span key={part} class="share-part">
                {part}
              </span>
            ))}
          </>
        )}
        note={(change) => {
          const only = leftOutBy(book, account, change);
          if (only !== undefined) return <Mark kind="left-out">Only if {only} happens</Mark>;
          return dayOfPart(book, change) > today ? <Mark>Later</Mark> : null;
        }}
        add={{ label: "Add a share change", run: () => setAdding(true) }}
        deleteLabel="Delete this share change"
        onDelete={(change) => deleteWithUndo(app, book, change, "The share change")}
      >
        {(change) => <ChangeFields book={book} account={account} change={change} />}
      </EditList>
      <p class="hint">A sale after the Forecast Start is paid into its cash account at the valuation on its day, less the tax on the gain. Of several on one day, the one added first counts first.</p>
      {adding && (
        <NewChange
          book={book}
          account={account}
          onClose={() => setAdding(false)}
          onCreate={(fields) => {
            setFresh(app.store.create("shareChange", account.scope, { account: account.id, ...fields, createdAt: Date.now() }));
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function ChangeFields({ book, account, change }: { book: Book; account: Row<"account">; change: Row<"shareChange"> }) {
  const { store } = useApp();
  const f = useFields(change);
  const event = eventOf(book.event, change);
  return (
    <>
      <EventDateField label="Date" {...f.day("date")} check={(dated) => dateError(shownDay(dated, event))} />
      <NumberField label="Shares" {...f.field("shares")} unit="shares" hint="Bought, or sold with a minus before the number." />
      <AmountField label="Total price" {...f.field("price")} check={priceError} hint="What was paid for all of them, or received." />
      <AccountPicker
        label="Cash account"
        {...f.field("cash")}
        none="None"
        only={cashOnly(account)}
        check={(cash) => cashError(cash, account.id, book.account)}
        hint="Pays for the shares in a forecast, or is paid for a sale."
      />
      <EventPicker
        label="Event"
        value={change.event}
        disabled={!f.can}
        check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
        onSave={(id) => make(store, takingOut(book, change, book.event.find((e) => e.id === id), Date.now()))}
        hint="In an Event, it happens only if the Event does, on a day counted from the Event’s date."
      />
    </>
  );
}

interface NewFields {
  date: string;
  offset: number | null;
  event: string | null;
  shares: number | null;
  price: number | null;
  cash: string | null;
}

function NewChange(props: { book: Book; account: Row<"account">; onClose: () => void; onCreate: (fields: NewFields) => void }) {
  const { book, account } = props;
  const draft = useDraft<NewFields>({ ...firstDay(book, account.event), shares: null, price: null, cash: null });
  const { date, offset, event: eventId, price, cash } = draft.values;
  const event = book.event.find((e) => e.id === eventId);
  const dayError = (dated: { date: string; offset: number | null }) => dateError(shownDay(dated, event));
  return (
    <NewSheet
      title="New share change"
      action="Add the share change"
      ready={dayError({ date, offset }) === undefined && priceError(price) === undefined && cashError(cash, account.id, book.account) === undefined}
      onClose={props.onClose}
      onCreate={() => props.onCreate(draft.values)}
    >
      <EventPicker label="Event" value={eventId} onSave={(id) => draft.set(firstDay(book, id))} />
      <EventDateField label="Date" date={date} offset={offset} event={event} onSave={(dated) => draft.set(dated)} check={dayError} />
      <NumberField label="Shares" {...draft.field("shares")} unit="shares" hint="Bought, or sold with a minus before the number." />
      <AmountField label="Total price" {...draft.field("price")} check={priceError} hint="What was paid for all of them, or received." />
      <AccountPicker label="Cash account" {...draft.field("cash")} none="None" only={cashOnly(account)} check={(id) => cashError(id, account.id, book.account)} />
    </NewSheet>
  );
}
