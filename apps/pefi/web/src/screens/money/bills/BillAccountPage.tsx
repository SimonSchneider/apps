// One Bill account: its Bills with what they cost, and what it is.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { goUp, Link, match, usePath } from "platform/ui/router.tsx";
import { type Household, defaultCurrency } from "../../../calc/plans/index.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { maxLength } from "../../../schema.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo } from "../../../ui/edit.ts";
import { AccountPicker, PatternField, Switch, TextField, WholeField, useFields } from "../../../ui/fields/index.ts";
import { amount } from "../../../ui/format.ts";
import { Card, Icon, Screen } from "../../../ui/widgets.tsx";
import { BillRows, YearlyOffNote } from "./BillRows.tsx";
import { nameError, recurrenceError } from "./checks.ts";
import { billList } from "./list.ts";
import { NewBill } from "./NewBill.tsx";
import { RateNotice } from "./RateNotice.tsx";
import { aboveEntry } from "../../../ui/above.ts";

const LIST = "/money/bills";

export function BillAccountPage({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const id = match("/money/bills/:id", usePath())?.["id"];
  if (!h) return null;
  const account = h.book.billAccount.find((a) => a.id === id);
  if (!account) {
    return (
      <Screen title="Bill account" back={LIST}>
        <div class="empty">
          <p>This bill account isn’t here. It may have been deleted.</p>
          <Link href={LIST} class="button">
            Every bill
          </Link>
        </div>
      </Screen>
    );
  }
  return <Page economy={economy} household={h} account={account} />;
}

function Page({ economy, household, account }: { economy: Row<"economy">; household: Household; account: Row<"billAccount"> }) {
  const { book } = household;
  const app = useApp();
  const f = useFields(account);
  const [adding, setAdding] = useState(false);
  const list = billList(household);
  const line = list.accounts.find((l) => l.account.id === account.id);
  const currency = defaultCurrency(book);
  const known = list.error === undefined;
  const back = aboveEntry(LIST);
  const remove = () => {
    // Its Bills and their amounts and Ends go with it, and come back with one Undo.
    deleteWithUndo(app, book, account, account.name || "The bill account");
    goUp(back);
  };
  return (
    <Screen title={account.name || "Bill account"} back={back} roomy>
      <RateNotice economy={economy} missing={list.missing} can={f.can} />
      <div class="bill-page">
        <div class="bill-main">
          <section class="card bill-sum" aria-label="This month">
            <h2>Its bills, a month</h2>
            <p class="figure amount">{known && line ? amount(line.monthly, currency) : "–"}</p>
            <p class="hint">
              {known && line ? `${amount(line.yearly, currency)} a year, as they are today. ` : "It can’t be counted without the exchange rate. "}
              {account.disabled && "It is switched off, so nothing of it is paid."}
            </p>
          </section>
          <YearlyOffNote text={line?.yearlyOff} />
          <section class="card bill-account" aria-label="Bills">
            <h2>Bills</h2>
            {!line || line.bills.length === 0 ? <p class="hint bill-none">No bills yet.</p> : <BillRows bills={line.bills} currency={currency} label="Its bills" />}
            {f.can && (
              <button type="button" class="wide bill-add" onClick={() => setAdding(true)}>
                <Icon name="plus" /> Add a bill
              </button>
            )}
          </section>
        </div>
        <div class="bill-side">
          <Card title="About">
            <TextField label="Name" {...f.field("name")} maxLength={maxLength.billAccount.name} required check={nameError} />
            <AccountPicker label="Pays from" {...f.field("from")} none="External" only={(a) => !a.startup} hint="External is nowhere: the bills are paid, and no account here pays them." />
            <PatternField label="Pays" {...f.field("recurrence")} recurring today={household.today} check={(pattern) => recurrenceError(pattern)} hint="Every bill of it is paid on these days, as one transfer each." />
            <WholeField label="Priority" {...f.field("priority")} hint="Of what moves on the same day, lower numbers go first." />
            <Switch label="Enabled" {...f.field("disabled")} inverted hint="Switched off, none of its bills are paid, and no forecast or budget counts them." />
          </Card>
          {f.can && (
            <section class="card bill-end" aria-label="More">
              <button type="button" class="danger wide" onClick={remove}>
                Delete the bill account
              </button>
              <p class="hint">Its bills go with it.</p>
            </section>
          )}
        </div>
      </div>
      {adding && f.can && <NewBill economy={economy} household={household} account={account.id} eventId={null} onClose={() => setAdding(false)} />}
    </Screen>
  );
}
