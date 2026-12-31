// One of every field of the kit (ui/fields), each bound to something stored,
// so that the kit can be seen, tried and tested by itself. Nothing leads here:
// the address is /more/fields, and only on localhost (local.ts), as its button
// writes made-up rows into the open economy. It is also the shortest example of how a screen
// uses the kit, a list of dated parts, moving between Events, and deleting
// with undo. The samples are found by their names, so renaming one takes it
// off this screen.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";
import { balanceId } from "../../model/ids.ts";
import { useBook } from "../../model/useBook.ts";
import { maxLength } from "../../schema.gen.ts";
import { useApp, useStore } from "../../ui/context.tsx";
import { deleteWithUndo, make, moving } from "../../ui/edit.ts";
import {
  AccountPicker,
  AccountTypePicker,
  AmountField,
  amountSaid,
  CategoryPicker,
  ChoiceField,
  CurrencyPicker,
  DatedParts,
  DateField,
  EventDateField,
  eventOf,
  EventPicker,
  LinkField,
  NewSheet,
  NotesField,
  PatternField,
  PercentField,
  PlaceFields,
  RecurrenceField,
  shownDay,
  Switch,
  TextField,
  useDraft,
  useFields,
  WholeField,
} from "../../ui/fields/index.ts";
import { Screen } from "../../ui/widgets.tsx";

const SAMPLE = "Sample";

/** Made-up things to try the fields on, in the open economy. */
function makeSamples(store: ReturnType<typeof useStore>, economyId: string): void {
  store.batch(() => {
    const now = Date.now();
    const type = store.create("accountType", economyId, { name: `${SAMPLE} type`, createdAt: now });
    const category = store.create("category", economyId, { name: `${SAMPLE} category`, createdAt: now });
    const event = store.create("event", economyId, { name: `${SAMPLE} event`, date: "2027-03-01", createdAt: now });
    const checking = store.create("account", economyId, { name: `${SAMPLE} checking`, accountType: type, createdAt: now });
    const savings = store.create("account", economyId, { name: `${SAMPLE} savings`, createdAt: now });
    // A balance's id follows from its account and its day (model/ids.ts).
    for (const [date, amount] of [["2026-12-01", "12000"], ["2026-12-31", "15500.5"]] as const) {
      store.put("balance", balanceId(checking, date), economyId, { account: checking, date, amount });
    }
    store.create("growth", economyId, { account: savings, model: "lognormal", rate: "0.07", volatility: "0.15", start: "2026-01-01", createdAt: now });
    store.create("transfer", economyId, { name: `${SAMPLE} transfer`, from: checking, to: savings, amountType: "fixed", amount: "2500", recurrence: "*-*-25", start: "2026-01-01", category, createdAt: now });
    store.create("transfer", economyId, { name: `${SAMPLE} transfer in the Event`, from: savings, to: checking, amountType: "fixed", amount: "50000", onceOffset: 20, startOffset: 0, event, createdAt: now });
    const salary = store.create("salary", economyId, { name: `${SAMPLE} salary`, to: checking, recurrence: "*-*-25", gross: true, createdAt: now });
    store.create("salaryAmount", economyId, { salary, amount: "40000", start: "2025-01-01", createdAt: now });
    store.create("salaryAmount", economyId, { salary, amount: "42000", start: "2026-04-01", createdAt: now });
    store.create("salaryAmount", economyId, { salary, amount: "normal(45000,1500)", start: "2027-04-01", createdAt: now });
    const bills = store.create("billAccount", economyId, { name: `${SAMPLE} bills`, from: checking, recurrence: "*-*-27", createdAt: now });
    const bill = store.create("bill", economyId, { name: `${SAMPLE} bill`, billAccount: bills, createdAt: now });
    store.create("billAmount", economyId, { bill, amount: "12", period: "monthly", currency: "EUR", start: "2026-01-01", createdAt: now });
  });
}

const sample = <T extends { name: string }>(rows: readonly T[], name: string): T | undefined => rows.find((row) => row.name === `${SAMPLE} ${name}`);

export function Fields({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const app = useApp();
  const book = useBook();
  if (!book) return null;
  const transfer = sample(book.transfer, "transfer");
  const inEvent = sample(book.transfer, "transfer in the Event");
  const checking = sample(book.account, "checking");
  const savings = sample(book.account, "savings");
  const salary = sample(book.salary, "salary");
  const bill = sample(book.bill, "bill");
  const growth = savings && book.growth.find((g) => g.account === savings.id);
  const billAmount = bill && book.billAmount.find((a) => a.bill === bill.id);
  const can = store.can("editor", economy.id);
  return (
    <Screen title="Field kit" back="/more">
      <p class="lead">One of every field that the editing screens are made of, each on something stored. Every field saves when it is left.</p>
      {!transfer && can && (
        <button type="button" class="primary wide" onClick={() => makeSamples(store, economy.id)}>
          Make samples
        </button>
      )}
      {transfer && <Transfer row={transfer} book={book} title="A transfer" />}
      {inEvent && <Transfer row={inEvent} book={book} title="A transfer in an Event" />}
      {growth && <Growth row={growth} />}
      {checking && (
        <Group title="An account">
          <Account row={checking} />
          {can && (
            <button type="button" class="danger" onClick={() => deleteWithUndo(app, book, checking, checking.name)}>
              Delete the account
            </button>
          )}
        </Group>
      )}
      {salary && <Salary row={salary} book={book} />}
      {bill && <Bill row={bill} />}
      {billAmount && <BillAmount row={billAmount} />}
    </Screen>
  );
}

function Group(props: { title: string; children: ComponentChildren }) {
  return (
    <section class="card" aria-label={props.title}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  );
}

function Transfer({ row, book, title }: { row: Row<"transfer">; book: Book; title: string }) {
  const store = useStore();
  const f = useFields(row);
  return (
    <Group title={title}>
      <div class="columns">
        <TextField label="Name" {...f.field("name")} maxLength={maxLength.transfer.name} required />
        <AccountPicker label="From" {...f.field("from")} none="External (income)" only={(a) => a.id !== row.to} />
        <AccountPicker label="To" {...f.field("to")} none="External (expense)" only={(a) => a.id !== row.from} />
        <ChoiceField label="Amount is" {...f.field("amountType")} options={[{ value: "fixed", name: "An amount" }, { value: "percent", name: "A percentage of the from account" }]} />
        {row.amountType === "percent" ? <PercentField label="Percentage" {...f.field("percent")} /> : <AmountField label="Amount" {...f.field("amount")} />}
        <WholeField label="Priority" {...f.field("priority")} hint="Of several transfers on one day, the lowest goes first." />
        <RecurrenceField label="Happens" {...f.recurrence()} />
        <EventDateField label="Start" {...f.day("start")} />
        <CategoryPicker label="Category" {...f.field("category")} />
        {/* Another Event is not just another reference: the days stay, so the dates are stored again. */}
        <EventPicker label="Event" {...f.field("event")} onSave={(id) => make(store, moving(book, row, book.event.find((e) => e.id === id)))} />
        <Switch label="Active" {...f.field("disabled")} inverted hint="A transfer that isn’t active is left out of everything." />
      </div>
    </Group>
  );
}

function Growth({ row }: { row: Row<"growth"> }) {
  const f = useFields(row);
  return (
    <Group title="A growth model">
      <div class="columns">
        <ChoiceField label="Model" {...f.field("model")} options={[{ value: "fixed", name: "Fixed" }, { value: "lognormal", name: "Lognormal" }]} />
        <PercentField label="Growth a year" {...f.field("rate")} />
        <PercentField label="Volatility a year" {...f.field("volatility")} />
        <EventDateField label="Start" {...f.day("start")} />
        <EventDateField label="End" {...f.day("end")} optional hint="The first day it no longer applies." />
      </div>
    </Group>
  );
}

function Account({ row }: { row: Row<"account"> }) {
  const f = useFields(row);
  return (
    <div class="columns">
      <AccountTypePicker label="Account type" {...f.field("accountType")} />
      <AmountField label="Upper limit" {...f.field("upperLimit")} optional placeholder="No limit" />
      <PatternField label="Growth is paid out" {...f.field("payoutPattern")} recurring optional />
      <Switch label="ISK" {...f.field("isk")} />
    </div>
  );
}

function Salary({ row, book }: { row: Row<"salary">; book: Book }) {
  const store = useStore();
  const app = useApp();
  const f = useFields(row);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const amounts = book.salaryAmount.filter((a) => a.salary === row.id);
  return (
    <Group title="A salary">
      <Switch label="Gross Salary" {...f.field("gross")} hint="Its amounts are before tax." />
      {row.gross && (
        <div class="columns">
          <PlaceFields kommun={row.kommun} forsamling={row.forsamling} maxLength={maxLength.salary.kommun} disabled={!f.can} onSave={f.save} />
        </div>
      )}
      <h3>Amounts</h3>
      <DatedParts
        label="Salary amounts"
        rows={amounts}
        start={(a) => shownDay({ date: a.start, offset: a.startOffset }, eventOf(book.event, a))}
        fresh={fresh}
        disabled={!f.can}
        summary={(a) => <span class="amount">{amountSaid(a.amount, book.economy.currency)}</span>}
        add={{ label: "New amount", run: () => setAdding(true) }}
        onDelete={(a) => deleteWithUndo(app, book, a, "The amount")}
      >
        {(a) => <SalaryAmount row={a} />}
      </DatedParts>
      {adding && (
        <NewAmount
          onClose={() => setAdding(false)}
          onCreate={(values) => {
            setFresh(store.create("salaryAmount", row.scope, { ...values, salary: row.id, createdAt: Date.now() }));
            setAdding(false);
          }}
        />
      )}
    </Group>
  );
}

function SalaryAmount({ row }: { row: Row<"salaryAmount"> }) {
  const f = useFields(row);
  return (
    <div class="columns">
      <AmountField label="Amount a month" {...f.field("amount")} />
      <EventDateField label="From" {...f.day("start")} />
    </div>
  );
}

function NewAmount(props: { onClose: () => void; onCreate: (values: { amount: string; start: string }) => void }) {
  const draft = useDraft({ amount: "", start: dateOf(today()) });
  return (
    <NewSheet title="New amount" ready={draft.values.amount !== "" && draft.values.start !== ""} onClose={props.onClose} onCreate={() => props.onCreate(draft.values)}>
      <AmountField label="Amount a month" {...draft.field("amount")} optional />
      <DateField label="From" {...draft.field("start")} />
    </NewSheet>
  );
}

function Bill({ row }: { row: Row<"bill"> }) {
  const f = useFields(row);
  return (
    <Group title="A bill">
      <LinkField label="Link" {...f.field("url")} maxLength={maxLength.bill.url} />
      <NotesField label="Notes" {...f.field("notes")} maxLength={maxLength.bill.notes} />
    </Group>
  );
}

function BillAmount({ row }: { row: Row<"billAmount"> }) {
  const f = useFields(row);
  return (
    <Group title="A bill’s amount">
      <div class="columns">
        <AmountField label="Amount" {...f.field("amount")} currency={row.currency} />
        <CurrencyPicker label="Currency" {...f.field("currency")} none="The economy’s" />
        <ChoiceField label="Each" {...f.field("period")} options={[{ value: "monthly", name: "Month" }, { value: "yearly", name: "Year" }]} />
      </div>
    </Group>
  );
}
