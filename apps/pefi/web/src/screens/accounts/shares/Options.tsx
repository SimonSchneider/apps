// A Startup Share account's options: rights to buy shares at a strike price.
// A forecast uses one on the day it ends, if a share is worth more then, and
// takes the strike price from its source account.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today as todayIs } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo } from "../../../ui/edit.ts";
import { AccountPicker, AmountField, DateField, EditList, NewSheet, NumberField, useDraft, useFields } from "../../../ui/fields/index.ts";
import { shortDate } from "../../../ui/format.ts";
import { dateError, sourceError } from "./checks.ts";
import { dayOfDate, optionsOf } from "./list.ts";
import { Mark } from "./Mark.tsx";
import { price, shares } from "./said.ts";

/** pefigo's checkRequired for a date of an option. */
const required = (date: string) => dateError(dayOfDate(date));

export function Options({ book, account, can }: { book: Book; account: Row<"account">; can: boolean }) {
  const app = useApp();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const today = dateOf(todayIs());
  const names = new Map(book.account.map((a) => [a.id, a.name]));
  return (
    <>
      <EditList
        label="Options"
        rows={optionsOf(book, account.id)}
        fresh={fresh}
        disabled={!can}
        empty="No options."
        summary={(option) => (
          <>
            <small>
              {option.end === "" ? "No end date" : `Used on ${shortDate(option.end)}`}
              {option.source !== null && `, paid from ${names.get(option.source) || "an account that is deleted"}`}
            </small>
            <span class="share-part">{shares(option.shares ?? 0)}</span>
            <span class="share-part">at {price(book, option.strike ?? 0)}</span>
          </>
        )}
        note={(option) => (option.end !== "" && option.end > today ? <Mark>Later</Mark> : <Mark>Earlier</Mark>)}
        add={{ label: "Add an option", run: () => setAdding(true) }}
        deleteLabel="Delete this option"
        onDelete={(option) => deleteWithUndo(app, book, option, "The option")}
      >
        {(option) => <OptionFields option={option} />}
      </EditList>
      {adding && (
        <NewOption
          account={account}
          onClose={() => setAdding(false)}
          onCreate={(fields) => {
            setFresh(app.store.create("option", account.scope, { account: account.id, ...fields, createdAt: Date.now() }));
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function OptionFields({ option }: { option: Row<"option"> }) {
  const f = useFields(option);
  return (
    <>
      <NumberField label="Shares" {...f.field("shares")} unit="shares" />
      <AmountField label="Strike price" {...f.field("strike")} hint="For one share." />
      <AccountPicker label="Paid from" {...f.field("source")} check={sourceError} hint="The account that pays the strike price when the option is used." />
      <DateField label="Granted" {...f.field("granted")} check={required} />
      <DateField label="Used on" {...f.field("end")} check={required} hint="On this day a forecast buys the shares, if one is worth more than the strike price then." />
    </>
  );
}

interface NewFields {
  shares: number | null;
  strike: number | null;
  source: string | null;
  granted: string;
  end: string;
}

function NewOption(props: { account: Row<"account">; onClose: () => void; onCreate: (fields: NewFields) => void }) {
  const draft = useDraft<NewFields>({ shares: null, strike: null, source: null, granted: dateOf(todayIs()), end: "" });
  const { source, granted, end } = draft.values;
  return (
    <NewSheet
      title="New option"
      action="Add the option"
      ready={sourceError(source) === undefined && required(granted) === undefined && required(end) === undefined}
      onClose={props.onClose}
      onCreate={() => props.onCreate(draft.values)}
    >
      <NumberField label="Shares" {...draft.field("shares")} unit="shares" />
      <AmountField label="Strike price" {...draft.field("strike")} hint="For one share." />
      <AccountPicker label="Paid from" {...draft.field("source")} />
      <DateField label="Granted" {...draft.field("granted")} />
      <DateField label="Used on" {...draft.field("end")} />
    </NewSheet>
  );
}
