// A new Bill needs a name and the Bill account that pays it. What it costs
// can be said at once, as its first amount: from today, or in an Event from
// the Event's date.
import type { Row } from "platform/sync/store.ts";
import { navigate } from "platform/ui/router.tsx";
import { dateOf } from "../../../calc/day.ts";
import { type Household, defaultCurrency } from "../../../calc/plans/index.ts";
import { maxLength } from "../../../schema.ts";
import { useStore } from "../../../ui/context.tsx";
import { AmountField, CategoryPicker, ChoiceField, CurrencyPicker, EventPicker, NewSheet, TextField, useDraft } from "../../../ui/fields/index.ts";
import { periods } from "./BillParts.tsx";
import { billPlace } from "./BillRows.tsx";
import { billAccountError, eventError, nameError } from "./checks.ts";

interface Values {
  name: string;
  billAccount: string;
  amount: string;
  period: string;
  currency: string;
  category: string | null;
  event: string | null;
}

/** `account` is the Bill account it starts in, and `eventId` the Event: it is charged only if the Event happens. */
export function NewBill({ economy, household, account, eventId, onClose }: { economy: Row<"economy">; household: Household; account: string | null; eventId: string | null; onClose: () => void }) {
  const store = useStore();
  const { book } = household;
  const accounts = household.stored.billAccounts;
  const known = (id: string) => accounts.some((a) => a.id === id);
  const draft = useDraft<Values>({
    name: "",
    billAccount: account !== null && known(account) ? account : accounts.length === 1 ? accounts[0]!.id : "",
    amount: "",
    period: "monthly",
    currency: "",
    category: null,
    event: book.event.some((e) => e.id === eventId) ? eventId : null,
  });
  const v = draft.values;
  const own = defaultCurrency(book);
  const create = () => {
    let id = "";
    store.batch(() => {
      id = store.create("bill", economy.id, { name: v.name, billAccount: v.billAccount, category: v.category, event: v.event, createdAt: Date.now() });
      if (v.amount === "") return;
      // As pefigo's first row of amounts: in the Bill's Event, on the Event's own date.
      const from = v.event === null ? { start: dateOf(household.today) } : { startOffset: 0 };
      store.create("billAmount", economy.id, { bill: id, amount: v.amount, period: v.period, currency: v.currency, event: v.event, ...from, createdAt: Date.now() });
    });
    // Its page takes the sheet's place, so that Back leads to its Bill account.
    navigate(billPlace(id), { replace: true });
  };
  const ready = nameError(v.name) === undefined && billAccountError(v.billAccount, known) === undefined;
  // One that isn't chosen yet says nothing, like a name that isn't typed yet: the bill can't be added until it is.
  return (
    <NewSheet title="New bill" action="Add the bill" ready={ready} onCreate={create} onClose={onClose}>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.bill.name} required placeholder="Such as Rent, or the name of who is paid" />
      <ChoiceField label="Bill account" {...draft.field("billAccount")} options={accounts.map((a) => ({ value: a.id, name: a.name || "No name" }))} check={(id) => (id === "" ? undefined : billAccountError(id, known))} hint="It pays the bill, on its days." />
      <AmountField
        label={v.period === "yearly" ? "Amount a year" : "Amount a month"}
        value={v.amount}
        onSave={(amount) => draft.set({ amount })}
        currency={v.currency || own}
        optional
        maxLength={maxLength.billAmount.amount}
        hint={v.event === null ? "From today. Later amounts are added on its page." : "From the Event’s date. Later amounts are added on its page."}
      />
      <ChoiceField label="Charged" {...draft.field("period")} options={periods} />
      <CurrencyPicker label="Currency" {...draft.field("currency")} none={`${own}, the Default Currency`} />
      <CategoryPicker label="Budget category" {...draft.field("category")} />
      <EventPicker label="Event" {...draft.field("event")} check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))} hint="In an Event, it is charged only if the Event happens." />
    </NewSheet>
  );
}
