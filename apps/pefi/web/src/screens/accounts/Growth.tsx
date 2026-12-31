// An account's growth models: the parts of how it grows, each from a day on.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today as todayIs } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";
import { maxLength } from "../../schema.gen.ts";
import { useApp } from "../../ui/context.tsx";
import { deleteWithUndo, make, moving } from "../../ui/edit.ts";
import { ChoiceField, DatedParts, EventDateField, EventPicker, PercentField, eventOf, shownDay, useFields } from "../../ui/fields/index.ts";
import { percent } from "../../ui/format.ts";
import { eventError, modelError, periodError } from "./checks.ts";
import { placedGrowth, rateOf } from "../../calc/plans/index.ts";

const models = [
  { value: "fixed", name: "Fixed: the same every year" },
  { value: "lognormal", name: "Lognormal: up and down, as shares" },
] as const;

const modelNames: Record<string, string> = { fixed: "Fixed", lognormal: "Lognormal" };

/** "Fixed 3,1 %" or "Lognormal about 7 %, volatility 15 %". */
function said(growth: Row<"growth">): string {
  const rate = rateOf(growth.rate);
  const name = modelNames[growth.model] ?? growth.model;
  const by = Number.isNaN(rate.mean) ? "" : ` ${rate.uncertain ? "about " : ""}${percent(rate.mean, 1)}`;
  const volatility = rateOf(growth.volatility);
  return `${name}${by}${growth.model === "lognormal" && !Number.isNaN(volatility.mean) ? `, volatility ${percent(volatility.mean, 1)}` : ""}`;
}

export function Growth({ book, account, can }: { book: Book; account: Row<"account">; can: boolean }) {
  const app = useApp();
  const [fresh, setFresh] = useState<string>();
  const rows = book.growth.filter((growth) => growth.account === account.id);
  const add = () => {
    // As pefigo's empty row: fixed, from today, or from the day of the account's Event.
    const event = eventOf(book.event, account);
    const from = event ? { start: "", startOffset: 0, event: event.id } : { start: dateOf(todayIs()) };
    setFresh(app.store.create("growth", account.scope, { account: account.id, model: "fixed", rate: "0", volatility: "0", ...from, createdAt: Date.now() }));
  };
  return (
    <DatedParts
      label="Growth models"
      rows={rows}
      fresh={fresh}
      disabled={!can}
      empty="No growth model: it holds what it holds, and nothing is added."
      start={(growth) => placedGrowth(book, growth).start}
      end={(growth) => placedGrowth(book, growth).end ?? undefined}
      // The Baseline leaves out what is in an Event that isn't planned (calc/plans/place.ts).
      onlyIf={(growth) => {
        const event = eventOf(book.event, growth);
        return event?.unplanned ? event.name || "its Event" : undefined;
      }}
      summary={said}
      add={{ label: "Add a growth model", run: add }}
      deleteLabel="Delete this growth model"
      onDelete={(growth) => deleteWithUndo(app, book, growth, "The growth model")}
    >
      {(growth) => <GrowthFields book={book} growth={growth} />}
    </DatedParts>
  );
}

function GrowthFields({ book, growth }: { book: Book; growth: Row<"growth"> }) {
  const { store } = useApp();
  const f = useFields(growth);
  const event = eventOf(book.event, growth);
  const [start, end] = [f.day("start"), f.day("end")];
  const dayOf = (dated: { date: string; offset: number | null }) => shownDay(dated, event);
  const at = placedGrowth(book, growth);
  return (
    <>
      <ChoiceField label="How it grows" {...f.field("model")} options={models} check={modelError} />
      <PercentField label="Rate a year" {...f.field("rate")} maxLength={maxLength.growth.rate} />
      {growth.model !== "fixed" && <PercentField label="Volatility a year" {...f.field("volatility")} maxLength={maxLength.growth.volatility} hint="How much a year usually differs from the rate." />}
      <EventDateField
        label="From"
        {...start}
        check={(dated) => {
          const wrong = periodError(dayOf(dated), at.end);
          return wrong.start ?? wrong.end;
        }}
      />
      <EventDateField
        label="Until"
        {...end}
        optional
        check={(dated) => (dated.date === "" && dated.offset === null ? undefined : periodError(at.start, dayOf(dated) ?? null).end)}
        hint="The first day it no longer applies. Without one, it goes on."
      />
      <EventPicker
        label="Event"
        value={growth.event}
        disabled={!f.can}
        check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
        onSave={(id) => make(store, moving(book, growth, book.event.find((e) => e.id === id)))}
        hint="In an Event, it applies only if the Event happens, on days counted from the Event’s date."
      />
    </>
  );
}
