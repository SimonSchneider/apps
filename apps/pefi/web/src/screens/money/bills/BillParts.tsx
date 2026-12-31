// The parts of a Bill: what it costs from a day on, and its Ends.
import type { Row } from "platform/sync/store.ts";
import { type Household, defaultCurrency } from "../../../calc/plans/index.ts";
import { maxLength } from "../../../schema.gen.ts";
import { AmountField, ChoiceField, CurrencyPicker, amountSaid } from "../../../ui/fields/index.ts";
import { type PartKind, Parts } from "../salaries/Parts.tsx";
import { amountDaysError, currencyError, endDateError, periodError } from "./checks.ts";

/** pefigo's two periods of a Bill Amount. */
export const periods = [
  { value: "monthly", name: "By the month" },
  { value: "yearly", name: "By the year" },
] as const;

/** "1 200 EUR a year": a Bill Amount as it is typed, in its own currency. */
export function billAmountSaid(amount: { amount: string; period: string; currency: string }, own: string): string {
  return `${amountSaid(amount.amount, amount.currency || own)} ${amount.period === "yearly" ? "a year" : "a month"}`;
}

const amounts: PartKind<"billAmount"> = {
  type: "billAmount",
  label: "Amounts",
  one: "amount",
  a: "an amount",
  empty: "No amount yet: it costs nothing.",
  from: "From",
  until: { label: "Until", hint: "The first day it no longer applies. Without one, it applies until the next amount.", optional: true },
  blank: (latest) => ({ amount: latest?.amount || "0", period: latest?.period || "monthly", currency: latest?.currency ?? "" }),
  summary: (row, book) => <span class="amount">{billAmountSaid(row, defaultCurrency(book))}</span>,
  wrong: amountDaysError,
  fields: (f, values, book) => (
    <>
      <AmountField label={values.period === "yearly" ? "Amount a year" : "Amount a month"} {...f.field("amount")} currency={values.currency || defaultCurrency(book)} maxLength={maxLength.billAmount.amount} />
      {/* An amount without a period is by the month, as pefigo reads it. */}
      <ChoiceField label="Charged" {...f.field("period")} value={values.period || "monthly"} options={periods} check={periodError} hint="One by the year is spread over the months: each has a twelfth." />
      <CurrencyPicker
        label="Currency"
        {...f.field("currency")}
        none={`${defaultCurrency(book)}, the Default Currency`}
        check={currencyError}
        hint="An amount in another currency is counted by its exchange rate, under More and Currency."
      />
    </>
  ),
};

const ends: PartKind<"billEnd"> = {
  type: "billEnd",
  label: "Ends",
  one: "End",
  a: "an End",
  empty: "No End: it goes on.",
  from: "End Date",
  blank: () => ({}),
  summary: () => "Nothing is charged",
  wrong: endDateError,
  fields: () => null,
};

/** Both lists of parts of a Bill. */
export function BillParts({ bill, household, can }: { bill: Row<"bill">; household: Household; can: boolean }) {
  const { book } = household;
  return (
    <>
      <Parts
        kind={amounts}
        parent={bill}
        rows={book.billAmount.filter((row) => row.bill === bill.id)}
        household={household}
        can={can}
        hint="What it costs from a day on, until the next amount or its own end."
      />
      <Parts
        kind={ends}
        parent={bill}
        rows={book.billEnd.filter((row) => row.bill === bill.id)}
        household={household}
        can={can}
        hint="From the earliest End, nothing of the bill is charged. One in an Event that isn’t planned doesn’t count."
      />
    </>
  );
}
