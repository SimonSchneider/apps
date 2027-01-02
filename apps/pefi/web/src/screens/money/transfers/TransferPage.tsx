// One Transfer Template: what it does today, and everything it is made of.
import type { Row } from "platform/sync/store.ts";
import { goUp, Link, match, navigate, usePath } from "platform/ui/router.tsx";
import { dateOf } from "../../../calc/day.ts";
import { type Household, type TemplateShown, transferTemplates } from "../../../calc/plans/index.ts";
import { answer, useHousehold } from "../../../model/useHousehold.ts";
import { maxLength } from "../../../schema.ts";
import { useApp, useCurrency } from "../../../ui/context.tsx";
import { deleteWithUndo, make, moving } from "../../../ui/edit.ts";
import { AccountPicker, AmountField, CategoryPicker, ChoiceField, EventDateField, EventPicker, PercentField, RecurrenceField, Switch, TextField, WholeField, amountSaid, eventOf, shownDay, useFields } from "../../../ui/fields/index.ts";
import { amount, percent, shortDate } from "../../../ui/format.ts";
import { Card, Screen } from "../../../ui/widgets.tsx";
import { moneyPlace } from "../links.ts";
import { amountTypeError, eventError, onceOnStart, recurrenceError, recurrenceWritten, startError } from "./checks.ts";
import { duplicate } from "./duplicate.ts";
import { Ends } from "./Ends.tsx";
import { markOf, rowOf } from "./list.ts";
import { amountTypes } from "./NewTransfer.tsx";
import { directionOf, recurrenceLong } from "./said.ts";
import { aboveEntry } from "../../../ui/above.ts";

const LIST = "/money/transfers";

export function TransferPage(_: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const id = match("/money/transfers/:id", usePath())?.["id"];
  if (!h) return null;
  const transfer = h.book.transfer.find((t) => t.id === id);
  if (!transfer) {
    return (
      <Screen title="Transfer" back={LIST}>
        <div class="empty">
          <p>This transfer isn’t here. It may have been deleted.</p>
          <Link href={LIST} class="button">
            Every transfer
          </Link>
        </div>
      </Screen>
    );
  }
  return <Page household={h} transfer={transfer} />;
}

/** What the calculations say of a transfer today: its row in the list, or what it would do if the Baseline didn't leave it out. */
interface Today {
  shown: TemplateShown | undefined;
  /** What it moves when charged today. undefined for one that is left out. */
  amount: number | undefined;
  state: string;
  why: string | undefined;
  /** The Event it waits for, when the Baseline leaves it out for its own Event. */
  waitsFor: string | null;
  error: string | undefined;
}

function todayOf(h: Household, transfer: Row<"transfer">): Today {
  const all = answer(() => transferTemplates(h));
  if (all.error !== undefined) return { shown: undefined, amount: undefined, state: "", why: undefined, waitsFor: null, error: all.error };
  const today = dateOf(h.today);
  const row = rowOf(all.value.rows, transfer.id);
  if (row) {
    const why =
      row.state === "disabled"
        ? "It is switched off, and moves nothing."
        : row.state === "inactive"
          ? row.end !== null && row.end <= today
            ? `It ended on ${shortDate(row.end)}.`
            : `It starts on ${shortDate(row.start)}.`
          : row.end !== null
            ? `Until ${shortDate(row.end)}.`
            : undefined;
    return { shown: row, amount: row.amount, state: markOf(row, today), why, waitsFor: null, error: undefined };
  }
  const out = all.value.leftOut.find((t) => t.id === transfer.id);
  const event = h.book.event.find((e) => e.id === out?.event);
  const why = out?.reason === "event" ? `It counts only if ${event?.name || "its Event"} happens.` : out ? "It uses an account of an Event that isn’t planned." : undefined;
  return { shown: out, amount: undefined, state: "Left out of the Baseline", why, waitsFor: out?.reason === "event" ? out.event : null, error: undefined };
}

function Page({ household, transfer }: { household: Household; transfer: Row<"transfer"> }) {
  const currency = useCurrency();
  const { book } = household;
  const app = useApp();
  const f = useFields(transfer);
  const event = eventOf(book.event, transfer);
  const now = todayOf(household, transfer);
  const accountName = (id: string | null) => book.account.find((a) => a.id === id)?.name || "an account";
  const direction = directionOf(transfer.from, transfer.to);
  const what = transfer.amountType === "percent" ? `${percent(transfer.percent ?? 0, 2)} of what ${accountName(transfer.from)} holds` : amountSaid(transfer.amount, currency);
  const where = direction === "income" ? `into ${accountName(transfer.to)}` : direction === "expense" ? `out of ${accountName(transfer.from)}` : `from ${accountName(transfer.from)} to ${accountName(transfer.to)}`;
  const verb = direction === "income" ? "Brings" : direction === "expense" ? "Takes" : "Moves";
  const once = onceOnStart(transfer);
  const startDay = shownDay({ date: transfer.start, offset: transfer.startOffset }, event);
  const back = aboveEntry(LIST);
  const remove = () => {
    deleteWithUndo(app, book, transfer, transfer.name || "The transfer");
    goUp(back);
  };
  const copy = () => {
    const id = duplicate(app.store, transfer, book.transferEnd);
    navigate(moneyPlace.transfer(id));
    app.toast({ text: `This is the copy of ${transfer.name || "the transfer"}` });
  };
  return (
    <Screen title={transfer.name || "Transfer"} back={back} roomy>
      <div class="transfer-page">
        <div class="transfer-main">
          <section class="card transfer-now" aria-label="Today">
            <h2>{now.amount === undefined ? "As of today" : "Moves, as of today"}</h2>
            {now.amount !== undefined && <p class="figure amount">{amount(now.amount, currency)}</p>}
            {now.error !== undefined ? (
              <p class="field-error" role="alert">
                {now.error}
              </p>
            ) : (
              <p class="hint">
                <span class={`mark${now.state === "Active" ? " now" : ""}`}>{now.state}</span> {now.why}
              </p>
            )}
            <p class="transfer-does">
              {verb} {what} {where}, {recurrenceLong(now.shown?.recurrence ?? transfer.recurrence)}.
            </p>
            {transfer.amountType === "percent" && now.amount !== undefined && <p class="hint">As the list counts it: of what the transfers before it bring in, starting from nothing. On the day itself it is taken of what the account holds, which Payday shows.</p>}
          </section>

          <Card title="About">
            <TextField label="Name" {...f.field("name")} maxLength={maxLength.transfer.name} required />
            <AccountPicker label="From" {...f.field("from")} none="External (income)" only={(a) => a.id !== transfer.to} />
            <AccountPicker label="To" {...f.field("to")} none="External (expense)" only={(a) => a.id !== transfer.from} />
          </Card>

          <Card title="Amount">
            <ChoiceField label="Amount is" {...f.field("amountType")} options={amountTypes} check={amountTypeError} />
            {transfer.amountType === "percent" ? (
              <PercentField label="Percentage" {...f.field("percent")} hint="Of what the from account holds when the transfer is made." />
            ) : (
              <AmountField label="Amount" {...f.field("amount")} maxLength={maxLength.transfer.amount} />
            )}
            <WholeField label="Priority" {...f.field("priority")} hint="Of several transfers on one day, the lowest goes first. Those with the same priority see what the accounts held before any of them." />
          </Card>
        </div>

        <div class="transfer-side">
          <Card title="When">
            <RecurrenceField
              label="Happens"
              {...f.recurrence()}
              check={(next) => recurrenceError(next, transfer.event !== null)}
              onSave={(fields) => f.save(recurrenceWritten(transfer, fields))}
              hint={once ? undefined : "On the days of its recurrence, from its start on."}
            />
            {/* One that happens once on its Start has one day, as in pefigo's form: the one above. */}
            {!once && <EventDateField label="Start" {...f.day("start")} check={(dated) => startError(shownDay(dated, event))} hint="The first day it can happen on." />}
            {once && startDay !== undefined && <p class="hint">It starts that day, and happens once.</p>}
            <Switch label="Enabled" {...f.field("disabled")} inverted hint="Switched off, it is kept but moves nothing." />
          </Card>

          <Card title="Ends">
            <Ends book={book} transfer={transfer} can={f.can} ends={now.shown?.end ?? null} leftOut={now.waitsFor} />
            <p class="hint">It applies up to the earliest End that counts. An End’s day is the first one it no longer applies on.</p>
          </Card>

          <Card title="Where it counts">
            <CategoryPicker label="Budget category" {...f.field("category")} none="None (not in the budget)" />
            <EventPicker
              label="Event"
              value={transfer.event}
              disabled={!f.can}
              check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
              onSave={(to) => make(app.store, moving(book, transfer, book.event.find((e) => e.id === to)))}
              hint="In an Event, it happens only if the Event does, on days counted from the Event’s date. Its Ends in the same Event come along."
            />
            <Switch label="Leave out of Cashflows" {...f.field("noCashflow")} hint="For money that only passes through, such as a meal card. It counts everywhere else." />
          </Card>

          {f.can && (
            <section class="card transfer-end" aria-label="More">
              <button type="button" class="wide" onClick={copy}>
                Duplicate
              </button>
              <button type="button" class="danger wide" onClick={remove}>
                Delete the transfer
              </button>
            </section>
          )}
        </div>
      </div>
    </Screen>
  );
}
