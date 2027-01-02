// One Bill: what it costs today, its amounts and Ends, and what it is.
import type { Row } from "platform/sync/store.ts";
import { goUp, Link, match, usePath } from "platform/ui/router.tsx";
import { type Household, defaultCurrency } from "../../../calc/plans/index.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { maxLength } from "../../../schema.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo, make, moving } from "../../../ui/edit.ts";
import { CategoryPicker, ChoiceField, EventPicker, inSentence, LinkField, NotesField, recurrenceSaid, Switch, TextField, useFields } from "../../../ui/fields/index.ts";
import { amount } from "../../../ui/format.ts";
import { Card, Screen } from "../../../ui/widgets.tsx";
import { BillParts } from "./BillParts.tsx";
import { YearlyOffNote } from "./BillRows.tsx";
import { billAccountError, eventError, nameError } from "./checks.ts";
import { type BillLine, billList, billStateNames } from "./list.ts";
import { RateNotice } from "./RateNotice.tsx";
import { aboveEntry } from "../../../ui/above.ts";

const LIST = "/money/bills";

export function BillPage({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const id = match("/money/bills/item/:id", usePath())?.["id"];
  if (!h) return null;
  const bill = h.book.bill.find((b) => b.id === id);
  if (!bill) {
    return (
      <Screen title="Bill" back={LIST}>
        <div class="empty">
          <p>This bill isn’t here. It may have been deleted.</p>
          <Link href={LIST} class="button">
            Every bill
          </Link>
        </div>
      </Screen>
    );
  }
  return <Page economy={economy} household={h} bill={bill} />;
}

function Page({ economy, household, bill }: { economy: Row<"economy">; household: Household; bill: Row<"bill"> }) {
  const { book } = household;
  const app = useApp();
  const f = useFields(bill);
  const list = billList(household);
  const account = list.accounts.find((l) => l.account.id === bill.billAccount);
  const line = account?.bills.find((l) => l.bill.id === bill.id);
  const back = aboveEntry(account ? `${LIST}/${account.account.id}` : LIST, LIST);
  const event = book.event.find((e) => e.id === bill.event);
  const accounts = household.stored.billAccounts;
  const remove = () => {
    deleteWithUndo(app, book, bill, bill.name || "The bill");
    goUp(back);
  };
  return (
    <Screen title={bill.name || "Bill"} back={back} roomy>
      {line?.shown && !line.shown.inBaseline && (
        <p class="note" role="status">
          <span>
            {event?.name || "Its Event"} isn’t planned, so nothing of this bill is charged. This shows what it would charge if {event?.name || "the Event"} happened.
          </span>
        </p>
      )}
      <RateNotice economy={economy} missing={list.missing} can={f.can} />
      <div class="bill-page">
        <div class="bill-main">
          <Now line={line} currency={defaultCurrency(book)} paid={account ? `${account.account.name || "Its bill account"} pays it ${inSentence(recurrenceSaid(account.account.recurrence))}.` : "It has no bill account, so nothing pays it."} />
          <YearlyOffNote text={line?.yearlyOff} />
          <BillParts bill={bill} household={household} can={f.can} />
        </div>
        <div class="bill-side">
          <Card title="About">
            <TextField label="Name" {...f.field("name")} maxLength={maxLength.bill.name} required check={nameError} />
            <ChoiceField
              label="Bill account"
              value={bill.billAccount ?? ""}
              disabled={!f.can}
              options={accounts.map((a) => ({ value: a.id, name: a.name || "No name" }))}
              check={(id) => billAccountError(id, (known) => accounts.some((a) => a.id === known))}
              onSave={(billAccount) => f.save({ billAccount })}
              hint="It pays the bill, on its days. Choosing another one moves the bill."
            />
            <CategoryPicker label="Budget category" {...f.field("category")} />
            <LinkField label="Link" {...f.field("url")} maxLength={maxLength.bill.url} hint="Where it is paid or cancelled. The list says whose it is, with the website’s icon." />
            <EventPicker
              label="Event"
              value={bill.event}
              disabled={!f.can}
              check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
              // Its parts that were where it was come along, as in pefigo.
              onSave={(to) => make(app.store, moving(book, bill, book.event.find((e) => e.id === to)))}
              hint="In an Event, it is charged only if the Event happens."
            />
            <NotesField label="Notes" {...f.field("notes")} maxLength={maxLength.bill.notes} />
            <Switch label="Enabled" {...f.field("disabled")} inverted hint="Switched off, nothing of it is charged, and no forecast or budget counts it." />
          </Card>
          {f.can && (
            <section class="card bill-end" aria-label="More">
              <button type="button" class="danger wide" onClick={remove}>
                Delete the bill
              </button>
            </section>
          )}
        </div>
      </div>
    </Screen>
  );
}

/** What the Bill costs today, in the Default Currency. */
function Now({ line, currency, paid }: { line: BillLine | undefined; currency: string; paid: string }) {
  const shown = line?.shown;
  return (
    <section class="card bill-sum" aria-label="Today">
      <h2>{shown && !shown.counted ? "It would cost, a month" : "It costs, a month"}</h2>
      {shown?.chargeError ? (
        // pefigo's words for a Bill of an unplanned Event that can't be converted.
        <p class="note" role="alert">
          <span>What the bill would charge is unavailable: {shown.chargeError}</span>
        </p>
      ) : (
        <>
          <p class="figure amount">{shown ? amount(shown.monthly, currency) : "–"}</p>
          <p class="hint">
            {shown ? `${amount(shown.yearly, currency)} a year. ` : "It can’t be counted without the exchange rate. "}
            {line && line.state !== "active" && `${billStateNames[line.state]}. `}
            {paid}
          </p>
        </>
      )}
    </section>
  );
}
