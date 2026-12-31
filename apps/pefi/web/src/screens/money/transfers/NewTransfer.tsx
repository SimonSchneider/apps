// A new Transfer Template: who it is from and to, how much, and when. Its
// priority, its category and its Ends are on its page.
import type { Row } from "platform/sync/store.ts";
import { navigate, useSearch } from "platform/ui/router.tsx";
import { dateOf, parts, today as todayIs } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";
import { maxLength } from "../../../schema.gen.ts";
import { useStore } from "../../../ui/context.tsx";
import { AccountPicker, AmountField, ChoiceField, EventDateField, EventPicker, NewSheet, PercentField, RecurrenceField, Switch, TextField, shownDay, useDraft } from "../../../ui/fields/index.ts";
import { moneyPlace } from "../links.ts";
import { type Schedule, amountTypeError, eventError, nameError, onceOnStart, recurrenceError, recurrenceWritten, startError } from "./checks.ts";

export const amountTypes = [
  { value: "fixed", name: "An amount" },
  { value: "percent", name: "A percentage of what the from account holds" },
] as const;

interface New extends Schedule {
  name: string;
  from: string | null;
  to: string | null;
  amountType: string;
  amount: string;
  percent: number | null;
  enabled: boolean;
}

/** When a new transfer is charged, until its form says otherwise: every month on today's day, from today on, or from the day of its Event. */
function startingIn(event: string | null): Schedule {
  const today = todayIs();
  const recurrence = `*-*-${String(parts(today).day).padStart(2, "0")}`;
  return event === null ? { recurrence, onceOffset: null, start: dateOf(today), startOffset: null, event } : { recurrence, onceOffset: null, start: "", startOffset: 0, event };
}

/** The sheet at /money/transfers/new. `?event=` starts it in that Event, and `?from=` and `?to=` with those accounts. */
export function NewTransfer({ economy, book, onClose }: { economy: Row<"economy">; book: Book; onClose: () => void }) {
  const store = useStore();
  const asked = new URLSearchParams(useSearch());
  const known = <T extends { id: string }>(rows: readonly T[], id: string | null): string | null => (id !== null && rows.some((row) => row.id === id) ? id : null);
  const draft = useDraft<New>({
    name: "",
    from: known(book.account, asked.get("from")),
    to: known(book.account, asked.get("to")),
    amountType: "fixed",
    amount: "",
    percent: null,
    // It counts from the start, as a new Salary and a new Bill account do. In pefigo a new one did nothing until it was turned on.
    enabled: true,
    ...startingIn(known(book.event, asked.get("event"))),
  });
  const v = draft.values;
  const event = book.event.find((e) => e.id === v.event);
  const once = onceOnStart(v);
  const wrong =
    nameError(v.name) ?? amountTypeError(v.amountType) ?? recurrenceError(v, v.event !== null) ?? (once ? undefined : startError(shownDay({ date: v.start, offset: v.startOffset }, event))) ?? eventError(v.event, (id) => book.event.some((e) => e.id === id));
  const create = () => {
    const { name, from, to, amountType, amount, percent, recurrence, onceOffset, start, startOffset } = draft.values;
    const id = store.create("transfer", economy.id, {
      name: name.trim(),
      from,
      to,
      amountType,
      amount: amount === "" ? "0" : amount,
      percent: percent ?? 0,
      priority: 0,
      recurrence,
      onceOffset,
      start,
      startOffset,
      disabled: !draft.values.enabled,
      event: draft.values.event,
      createdAt: Date.now(),
    });
    // Its page takes the sheet's place, so that Back leads to the list.
    navigate(moneyPlace.transfer(id), { replace: true });
  };
  return (
    <NewSheet title="New transfer" action="Add the transfer" ready={wrong === undefined} onCreate={create} onClose={onClose}>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.transfer.name} required />
      <AccountPicker label="From" {...draft.field("from")} none="External (income)" only={(a) => a.id !== v.to} />
      <AccountPicker label="To" {...draft.field("to")} none="External (expense)" only={(a) => a.id !== v.from} />
      <ChoiceField label="Amount is" {...draft.field("amountType")} options={amountTypes} check={amountTypeError} />
      {v.amountType === "percent" ? (
        <PercentField label="Percentage" {...draft.field("percent")} hint="Of what the from account holds when the transfer is made." />
      ) : (
        <AmountField label="Amount" {...draft.field("amount")} maxLength={maxLength.transfer.amount} />
      )}
      <RecurrenceField label="Happens" recurrence={v.recurrence} onceOffset={v.onceOffset} event={event} check={(next) => recurrenceError(next, v.event !== null)} onSave={(fields) => draft.set(recurrenceWritten(draft.values, fields))} />
      {!once && (
        <EventDateField
          label="Start"
          date={v.start}
          offset={v.startOffset}
          event={event}
          check={(dated) => startError(shownDay(dated, event))}
          onSave={(dated) => draft.set({ start: dated.date, startOffset: dated.offset })}
          hint="The first day it can happen on."
        />
      )}
      <EventPicker label="Event" value={v.event} onSave={(id) => draft.set(startingIn(id))} hint="In an Event, it happens only if the Event does, on days counted from the Event’s date." />
      <Switch label="Enabled" {...draft.field("enabled")} hint="Switched off, it is kept but moves nothing." />
    </NewSheet>
  );
}
