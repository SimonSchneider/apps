// The parts of a Salary: its amounts and its Ends, and for a Gross Salary the
// time away from work that changes what a month pays. The words for the
// Swedish things are Försäkringskassan's own.
import type { Row } from "platform/sync/store.ts";
import { type Household, defaultCurrency } from "../../../calc/plans/index.ts";
import { maxLength } from "../../../schema.gen.ts";
import { AmountField, amountSaid, NumberField } from "../../../ui/fields/index.ts";
import { num } from "../../../ui/format.ts";
import { leaveError, startError } from "./checks.ts";
import { type PartKind, Parts } from "./Parts.tsx";

/** "25 vacation days": a number of days with at most one decimal, and what they are. Nothing for none. */
function days(n: number | null, one: string, more = `${one}s`): string | undefined {
  if (!n) return undefined;
  return `${num(n, Number.isInteger(n) ? 0 : 1)} ${n === 1 ? one : more}`;
}

const listed = (parts: (string | undefined)[], none: string): string => parts.filter((part) => part !== undefined).join(" · ") || none;

const amounts: PartKind<"salaryAmount"> = {
  type: "salaryAmount",
  label: "Amounts",
  one: "amount",
  a: "an amount",
  empty: "No amount yet: it pays nothing.",
  from: "From",
  blank: (latest) => ({ amount: latest?.amount || "0" }),
  summary: (row, book) => <span class="amount">{amountSaid(row.amount, defaultCurrency(book))}</span>,
  wrong: (at) => ({ start: startError(at.start) }),
  fields: (f) => <AmountField label="Amount a month" {...f.field("amount")} maxLength={maxLength.salaryAmount.amount} />,
};

const ends: PartKind<"salaryEnd"> = {
  type: "salaryEnd",
  label: "Ends",
  one: "End",
  a: "an End",
  empty: "No End: it goes on.",
  from: "End Date",
  blank: () => ({}),
  summary: () => "Nothing is paid",
  wrong: (at) => ({ start: startError(at.start, "an End Date") }),
  fields: () => null,
};

const adjustments: PartKind<"salaryAdjustment"> = {
  type: "salaryAdjustment",
  label: "Adjustments",
  one: "adjustment",
  a: "an adjustment",
  empty: "None: every month pays the whole salary.",
  from: "From",
  blank: (latest) => ({ vacationDays: latest?.vacationDays ?? 0, sickDays: latest?.sickDays ?? 0, sickOccasions: latest?.sickOccasions ?? 0, vabDays: latest?.vabDays ?? 0 }),
  summary: (row) =>
    listed(
      [
        days(row.vacationDays, "vacation day"),
        row.sickOccasions && row.sickDays ? `sick ${num(row.sickOccasions, Number.isInteger(row.sickOccasions) ? 0 : 1)} × ${days(row.sickDays, "day")}` : undefined,
        days(row.vabDays, "VAB day"),
      ],
      "No time away",
    ),
  wrong: (at) => ({ start: startError(at.start) }),
  fields: (f) => (
    <>
      <NumberField label="Vacation days a year" {...f.field("vacationDays")} unit="days" hint="Each gives a semestertillägg: 0,8 % of a month’s salary on top." />
      <NumberField label="Sick days each time" {...f.field("sickDays")} unit="days" hint="The first is the karensdag, without pay. The others have sjuklön: 80 % of the salary." />
      <NumberField label="Times sick a year" {...f.field("sickOccasions")} unit="times" />
      <NumberField label="VAB days a year" {...f.field("vabDays")} unit="days" hint="Vård av barn: at home with a sick child. No salary, and tillfällig föräldrapenning from Försäkringskassan." />
    </>
  ),
};

const partialLeaves: PartKind<"partialLeave"> = {
  type: "partialLeave",
  label: "Partial parental leave",
  one: "leave",
  a: "a leave",
  empty: "None.",
  from: "From",
  until: { label: "Until", hint: "The first day it no longer applies. A leave needs one.", optional: false },
  blank: () => ({ sjukDays: 0, lagstaDays: 0, skippedDays: 0 }),
  summary: (row) => listed([days(row.sjukDays, "day at sjukpenningnivå", "days at sjukpenningnivå"), days(row.lagstaDays, "day at lägstanivå", "days at lägstanivå"), days(row.skippedDays, "work day off", "work days off")], "No days"),
  wrong: leaveError,
  fields: (f) => (
    <>
      <NumberField label="Days a year at sjukpenningnivå" {...f.field("sjukDays")} unit="days" hint="Föräldrapenning of just under 80 % of the salary, which counts up to 10 prisbasbelopp a year." />
      <NumberField label="Days a year at lägstanivå" {...f.field("lagstaDays")} unit="days" hint="Föräldrapenning of 180 kr a day." />
      <NumberField label="Work days off a year" {...f.field("skippedDays")} unit="days" hint="The work days without salary that the leave is taken on." />
    </>
  ),
};

const fullLeaves: PartKind<"fullLeave"> = {
  type: "fullLeave",
  label: "Full parental leave",
  one: "leave",
  a: "a leave",
  empty: "None.",
  from: "From",
  until: { label: "Until", hint: "The first day back. A leave needs one.", optional: false },
  blank: () => ({ sjukDaysPerWeek: 0 }),
  summary: (row) => listed([days(row.sjukDaysPerWeek, "day a week at sjukpenningnivå", "days a week at sjukpenningnivå")], "No days with föräldrapenning"),
  wrong: leaveError,
  fields: (f) => <NumberField label="Days a week at sjukpenningnivå" {...f.field("sjukDaysPerWeek")} unit="days" hint="Föräldrapenning for this many days a week takes the salary’s place. The other days are without pay." />,
};


/** Every list of parts of a Salary. A net Salary has only amounts and Ends, as in pefigo. */
export function SalaryParts({ salary, household, can }: { salary: Row<"salary">; household: Household; can: boolean }) {
  const { book } = household;
  const of = <T extends { salary: string | null }>(rows: readonly T[]) => rows.filter((row) => row.salary === salary.id);
  return (
    <>
      <Parts
        kind={amounts}
        parent={salary}
        rows={of(book.salaryAmount)}
        household={household}
        can={can}
        hint={salary.gross ? "What it pays a month before tax, from a day on until the next amount." : "What it pays a month, from a day on until the next amount."}
      />
      {salary.gross && (
        <>
          <Parts kind={adjustments} parent={salary} rows={of(book.salaryAdjustment)} household={household} can={can} hint="The time away from work in a year, from a day on. Every month’s pay has a twelfth of it." />
          <Parts kind={partialLeaves} parent={salary} rows={of(book.partialLeave)} household={household} can={can} hint="Days of parental leave in a year of work, with föräldrapenning from Försäkringskassan for them." />
          <Parts kind={fullLeaves} parent={salary} rows={of(book.fullLeave)} household={household} can={can} hint="A time without salary, with föräldrapenning from Försäkringskassan in its place." />
        </>
      )}
      <Parts kind={ends} parent={salary} rows={of(book.salaryEnd)} household={household} can={can} hint="From the earliest End, nothing of the salary is paid. One in an Event that isn’t planned doesn’t count." />
    </>
  );
}
