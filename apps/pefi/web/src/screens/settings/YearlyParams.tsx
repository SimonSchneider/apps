import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, dayOf, today } from "../../calc/day.ts";
import { useBook } from "../../model/useBook.ts";
import { useApp, useStore } from "../../ui/context.tsx";
import { deleteWithUndo } from "../../ui/edit.ts";
import { AmountField, applying, DatedParts, DateField, NewSheet, PercentField, useDraft, useFields } from "../../ui/fields/index.ts";
import { amount, percent, shortDate } from "../../ui/format.ts";
import { Screen } from "../../ui/widgets.tsx";

/** What each number is for, said under its field. They are Sweden's, so they are in kronor whatever the economy counts in. */
const hints = {
  inkomstbasbelopp: "The ITP1 pension of a gross salary is 4,5\u00a0% of the salary up to 7,5 inkomstbasbelopp a year, and 30\u00a0% of what is above.",
  prisbasbelopp: "Föräldrapenning, sick pay and VAB count a salary up to 10 prisbasbelopp a year.",
  schablonranta: "The tax on an ISK is 30\u00a0% of this rate, on its kapitalunderlag: a fourth of what the account is worth at the start of each quarter and of what is paid in during the year.",
  iskFribelopp: "The skattefri grundnivå: what comes off an ISK’s kapitalunderlag before the tax, once a year. Each ISK gets all of it.",
};

type Values = Pick<Row<"yearlyParams">, "start" | "inkomstbasbelopp" | "prisbasbelopp" | "schablonranta" | "iskFribelopp">;

const start = (row: Row<"yearlyParams">) => (row.start === "" ? undefined : dayOf(row.start));

/** Sweden's amounts and rates, which are decided for each year and typed in here once a year. */
export function YearlyParams({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const app = useApp();
  const book = useBook();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  if (!book) return null;
  const rows = book.yearlyParams;
  // A new year starts from the numbers of the latest one, which is what they are closest to.
  const latest = applying(rows, Infinity, start);
  const next = latest?.start ? `${Number(latest.start.slice(0, 4)) + 1}-01-01` : `${dateOf(today()).slice(0, 4)}-01-01`;
  return (
    <Screen title="Yearly parameters" back="/more">
      <p class="lead">
        Sweden’s amounts and rates of each year, which salaries, parental leave and ISK accounts are worked out with. Each row counts from its day on, until the next one. Add one when the new year’s are decided.
      </p>
      <DatedParts
        label="Yearly parameters"
        rows={rows}
        start={start}
        fresh={fresh}
        empty="No yearly parameters yet. Until there are, each of them counts as 0."
        disabled={!store.can("editor", economy.id)}
        summary={(row) => (
          <>
            <span class="amount">PBB {amount(row.prisbasbelopp ?? 0, "SEK")}</span>
            <span class="amount">IBB {amount(row.inkomstbasbelopp ?? 0, "SEK")}</span>
          </>
        )}
        add={{ label: "Add a year", run: () => setAdding(true) }}
        deleteLabel="Delete this year"
        onDelete={(row) => deleteWithUndo(app, book, row, row.start === "" ? "The year" : `The year from ${shortDate(row.start)}`)}
      >
        {(row) => <ParamFields row={row} />}
      </DatedParts>
      {adding && (
        <NewYear
          initial={{
            start: next,
            inkomstbasbelopp: latest?.inkomstbasbelopp ?? null,
            prisbasbelopp: latest?.prisbasbelopp ?? null,
            schablonranta: latest?.schablonranta ?? null,
            iskFribelopp: latest?.iskFribelopp ?? null,
          }}
          copied={latest !== undefined}
          onClose={() => setAdding(false)}
          onCreate={(values) => {
            setFresh(store.create("yearlyParams", economy.id, { ...values, createdAt: Date.now() }));
            setAdding(false);
          }}
        />
      )}
    </Screen>
  );
}

function ParamFields({ row }: { row: Row<"yearlyParams"> }) {
  const f = useFields(row);
  return (
    <div class="columns">
      <DateField label="From" {...f.field("start")} hint="The first day these count on." />
      <AmountField label="Inkomstbasbelopp" {...f.field("inkomstbasbelopp")} currency="SEK" hint={hints.inkomstbasbelopp} />
      <AmountField label="Prisbasbelopp" {...f.field("prisbasbelopp")} currency="SEK" hint={hints.prisbasbelopp} />
      <PercentField label="Schablonränta" {...f.field("schablonranta")} hint={`${hints.schablonranta}${row.schablonranta ? ` Now ${percent(row.schablonranta * 0.3, 3)} a year.` : ""}`} />
      <AmountField label="ISK fribelopp" {...f.field("iskFribelopp")} currency="SEK" hint={hints.iskFribelopp} />
    </div>
  );
}

function NewYear(props: { initial: Values; copied: boolean; onClose: () => void; onCreate: (values: Values) => void }) {
  const draft = useDraft<Values>(props.initial);
  return (
    <NewSheet title="New year" action="Add the year" ready={draft.values.start !== ""} onClose={props.onClose} onCreate={() => props.onCreate(draft.values)}>
      {props.copied && <p class="hint">The numbers are those of the latest year. Change the ones that are new.</p>}
      <DateField label="From" {...draft.field("start")} />
      <AmountField label="Inkomstbasbelopp" {...draft.field("inkomstbasbelopp")} currency="SEK" />
      <AmountField label="Prisbasbelopp" {...draft.field("prisbasbelopp")} currency="SEK" />
      <PercentField label="Schablonränta" {...draft.field("schablonranta")} />
      <AmountField label="ISK fribelopp" {...draft.field("iskFribelopp")} currency="SEK" />
    </NewSheet>
  );
}
