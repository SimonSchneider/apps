// An account's balances: how they went as a chart, and each of them to change,
// add or remove. pefigo has them only in the table of Balances.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, dayOf, today as todayIs } from "../../calc/day.ts";
import { record } from "../../model/balances.ts";
import type { Book } from "../../model/book.ts";
import { balanceId } from "../../model/ids.ts";
import { TimeChart } from "../../ui/charts/TimeChart.tsx";
import { useApp, useCurrency } from "../../ui/context.tsx";
import { AmountField, DateField, EditList, NewSheet, useDraft } from "../../ui/fields/index.ts";
import { amount, shortDate } from "../../ui/format.ts";
import { count } from "../../ui/widgets.tsx";
import { spread } from "../balances/CheckIn.tsx";
import { type Recorded, accountHistory, recordedOn } from "../../calc/plans/index.ts";
import { clear } from "../balances/write.ts";
import { balanceError } from "./checks.ts";

/** How many balances are listed before the rest is asked for. */
const FIRST = 6;

export function History({ book, account, can, color }: { book: Book; account: Row<"account">; can: boolean; color: string | null }) {
  const currency = useCurrency();
  const app = useApp();
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const today = todayIs();
  const list = recordedOn(book, account.id);
  const newest = [...list].reverse();
  const shown = all ? newest : newest.slice(0, FIRST);
  const history = accountHistory(list, today);
  return (
    <>
      {history.length > 1 && <TimeChart label={`What ${account.name} held`} mode="lines" today={today} series={[{ id: account.id, name: account.name, color, history }]} currency={currency} />}
      <EditList
        label="Balances"
        rows={shown.map((r) => ({ ...r, id: r.balance.id }))}
        fresh={fresh}
        disabled={!can}
        empty="No balance yet."
        summary={(r) => (
          <>
            <small>{shortDate(r.date)}</small>
            {Number.isNaN(r.mean) ? r.balance.amount : `${r.uncertain ? "≈\u00a0" : ""}${amount(r.mean, currency)}`}
          </>
        )}
        note={(r) => (r.uncertain ? <span class="mark">{spread(r, currency)}</span> : r.day > today ? <span class="mark">Later</span> : undefined)}
        add={{ label: "Add a balance", run: () => setAdding(true) }}
        deleteLabel="Delete this balance"
        onDelete={(r) => clear(app, r.balance, account.name)}
      >
        {(r) => <BalanceFields book={book} account={account} recorded={r} onMoved={setFresh} />}
      </EditList>
      {newest.length > FIRST && (
        <button type="button" class="text-button history-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show only the latest" : `Show all ${count(newest.length, "balance")}`}
        </button>
      )}
      {adding && (
        <NewBalance
          account={account}
          taken={(date) => list.some((r) => r.date === date)}
          onClose={() => setAdding(false)}
          onCreate={(date, stored) => {
            record(app.store, account.scope, account.id, date, stored);
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function BalanceFields(props: { book: Book; account: Row<"account">; recorded: Recorded; onMoved: (id: string) => void }) {
  const { store, toast } = useApp();
  const { account, recorded } = props;
  const balance = recorded.balance;
  const can = store.can("editor", balance.scope);
  // A balance is known by its account and its day, so another day is another balance: this one goes and that one comes, as one step.
  const move = (date: string) => {
    const to = balanceId(account.id, date);
    store.batch(() => {
      store.put("balance", to, balance.scope, { account: account.id, date, amount: balance.amount });
      store.remove(balance);
    });
    props.onMoved(to);
    toast({
      text: `Moved the balance to ${shortDate(date)}`,
      action: {
        label: "Undo",
        run: () =>
          store.batch(() => {
            const moved = store.get("balance", to);
            if (moved) store.remove(moved);
            store.restore(balance);
          }),
      },
    });
  };
  const taken = (to: string) => (recordedOn(props.book, account.id).some((r) => r.date === to) ? `There is already a balance on ${shortDate(to)}. Change that one, or delete it first.` : undefined);
  return (
    <>
      <DateField label="Day" value={balance.date} disabled={!can} check={taken} onSave={move} />
      <AmountField label="Balance" value={balance.amount} disabled={!can} onSave={(stored) => store.update(balance, { amount: stored })} />
    </>
  );
}

function NewBalance(props: { account: Row<"account">; taken: (date: string) => boolean; onCreate: (date: string, stored: string) => void; onClose: () => void }) {
  const draft = useDraft({ date: dateOf(todayIs()), amount: "" });
  const { date, amount: typed } = draft.values;
  // pefigo's check of a balance, and one account has one balance a day.
  const wrong = (day: string) => (props.taken(day) ? `There is already a balance on ${shortDate(day)}. Change that one in the list.` : balanceError(props.account.id, day === "" ? undefined : dayOf(day)));
  return (
    <NewSheet title={`New balance of ${props.account.name}`} action="Record it" ready={date !== "" && typed !== ""} onCreate={() => props.onCreate(date, typed)} onClose={props.onClose}>
      <DateField label="Day" {...draft.field("date")} check={wrong} />
      <AmountField label="Balance" {...draft.field("amount")} optional />
    </NewSheet>
  );
}
