import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today } from "../../calc/day.ts";
import { useBook } from "../../model/useBook.ts";
import { maxLength } from "../../schema.ts";
import { painted } from "../../ui/charts/colors.ts";
import { useApp, useStore } from "../../ui/context.tsx";
import { deleteWithUndo } from "../../ui/edit.ts";
import { automaticOf, ColorField, DateField, EditList, NewSheet, paintOf, TextField, useDraft, useFields } from "../../ui/fields/index.ts";
import { fromToday, shortDate } from "../../ui/format.ts";
import { Screen } from "../../ui/widgets.tsx";

/**
 * The days to see in the charts, such as a retirement. They belong to the
 * Future, and More leads here too: `back` is where the screen was opened from.
 */
export function SpecialDates({ economy, back = "/more" }: { economy: Row<"economy">; back?: string }) {
  const store = useStore();
  const app = useApp();
  const book = useBook();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  if (!book) return null;
  const all = book.specialDate;
  const rows = [...all].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  const now = dateOf(today());
  return (
    <Screen title="Special Dates" back={back}>
      <p class="lead">Days to see as lines in the charts, such as a retirement or the day a loan is paid. The forecast on the overview runs until the last of them.</p>
      <EditList
        label="Special Dates"
        rows={rows}
        fresh={fresh}
        empty="No Special Dates yet. Without one, the overview has no forecast."
        disabled={!store.can("editor", economy.id)}
        summary={(row) => (
          <>
            <span {...painted(paintOf(all, row), "swatch")} />
            {row.name || "No name"}
            <small>{row.date === "" ? "No date" : `${shortDate(row.date)}, ${fromToday(now, row.date)}`}</small>
          </>
        )}
        add={{ label: "Add a Special Date", run: () => setAdding(true) }}
        deleteLabel="Delete this Special Date"
        onDelete={(row) => deleteWithUndo(app, book, row, row.name)}
      >
        {(row) => <SpecialDateFields row={row} automatic={automaticOf(all, row)} />}
      </EditList>
      {adding && (
        <NewSpecialDate
          automatic={automaticOf(all)}
          onClose={() => setAdding(false)}
          onCreate={(fields) => {
            setFresh(store.create("specialDate", economy.id, { ...fields, createdAt: Date.now() }));
            setAdding(false);
          }}
        />
      )}
    </Screen>
  );
}

function SpecialDateFields({ row, automatic }: { row: Row<"specialDate">; automatic: string }) {
  const f = useFields(row);
  return (
    <>
      <TextField label="Name" {...f.field("name")} maxLength={maxLength.specialDate.name} required />
      <DateField label="Date" {...f.field("date")} />
      <ColorField label="Color" {...f.field("color")} automatic={automatic} />
    </>
  );
}

function NewSpecialDate(props: { automatic: string; onClose: () => void; onCreate: (fields: { name: string; date: string; color: string }) => void }) {
  const draft = useDraft({ name: "", date: "", color: "" });
  const { name, date } = draft.values;
  return (
    <NewSheet title="New Special Date" action="Add the Special Date" ready={name.trim() !== "" && date !== ""} onClose={props.onClose} onCreate={() => props.onCreate(draft.values)}>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.specialDate.name} required />
      <DateField label="Date" {...draft.field("date")} />
      <ColorField label="Color" {...draft.field("color")} automatic={props.automatic} />
    </NewSheet>
  );
}
