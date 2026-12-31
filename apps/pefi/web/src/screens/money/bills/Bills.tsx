// The Bills: every Bill account with its Bills, what each costs a month today
// in the Default Currency, and what they come to.
import type { Row } from "platform/sync/store.ts";
import { goBack, Link, usePath, useSearch } from "platform/ui/router.tsx";
import { type Household, defaultCurrency } from "../../../calc/plans/index.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { useStore } from "../../../ui/context.tsx";
import { recurrenceSaid } from "../../../ui/fields/index.ts";
import { amount } from "../../../ui/format.ts";
import { Icon, Screen, count } from "../../../ui/widgets.tsx";
import { BillRows, Costs, YearlyOffNote } from "./BillRows.tsx";
import { type AccountLine, type BillList, billList } from "./list.ts";
import { NewBill } from "./NewBill.tsx";
import { NewBillAccount } from "./NewBillAccount.tsx";
import { RateNotice } from "./RateNotice.tsx";

const LIST = "/money/bills";
const NEW = "/money/bills/new";
const NEW_BILL = "/money/bills/item/new";

export function Bills({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const store = useStore();
  const path = usePath();
  const search = useSearch();
  if (!h) return null;
  return <List economy={economy} household={h} can={store.can("editor", economy.id)} path={path} search={search} />;
}

function List({ economy, household, can, path, search }: { economy: Row<"economy">; household: Household; can: boolean; path: string; search: string }) {
  const list = billList(household);
  const currency = defaultCurrency(household.book);
  const asked = new URLSearchParams(search);
  const close = () => goBack(LIST);
  const add = can && (
    <Link href={NEW} class="icon-button" aria-label="Add a bill account">
      <Icon name="plus" />
    </Link>
  );
  return (
    <Screen title="Bills" back="/money" roomy action={add}>
      <RateNotice economy={economy} missing={list.missing} can={can} />
      {list.accounts.length === 0 ? (
        <div class="empty">
          <p>There are no bills yet. Bills are what is paid again and again: rent, insurance, subscriptions. A bill account pays its bills together, from one account.</p>
          {can && (
            <Link href={NEW} class="button primary">
              Add a bill account
            </Link>
          )}
        </div>
      ) : (
        <>
          <Total list={list} currency={currency} />
          <ul class="bill-accounts" aria-label="Bill accounts">
            {list.accounts.map((line) => (
              <Account key={line.account.id} line={line} currency={currency} can={can} known={list.error === undefined} />
            ))}
          </ul>
        </>
      )}
      {can && path === NEW && <NewBillAccount economy={economy} onClose={close} />}
      {can && path === NEW_BILL && <NewBill economy={economy} household={household} account={asked.get("account")} eventId={asked.get("event")} onClose={close} />}
    </Screen>
  );
}

/** What every Bill that is charged costs a month, and which are left out of it. */
function Total({ list, currency }: { list: BillList; currency: string }) {
  const bills = list.accounts.flatMap((line) => line.bills);
  const out = bills.filter((line) => !line.counted).length;
  return (
    <section class="card bill-sum" aria-label="Every bill">
      <h2>Every bill, a month</h2>
      <p class="figure amount">{list.error === undefined ? amount(list.monthly, currency) : "–"}</p>
      <p class="hint">
        {list.error === undefined ? `${amount(list.yearly, currency)} a year, as they are today. ` : "It can’t be counted without the exchange rate. "}
        {list.error === undefined && out > 0 && `${count(out, "bill")} ${out === 1 ? "isn’t" : "aren’t"} counted: switched off, or only if an Event happens that isn’t planned.`}
      </p>
    </section>
  );
}

function Account({ line, currency, can, known }: { line: AccountLine; currency: string; can: boolean; known: boolean }) {
  const { account } = line;
  const facts = [line.from === undefined ? "External" : `from ${line.from}`, recurrenceSaid(account.recurrence)];
  return (
    <li class="card bill-account">
      <Link href={`${LIST}/${account.id}`} class="bill-row bill-account-head">
        <span class="bill-who">
          <span class="bill-account-name">{account.name || "No name"}</span>
          <small>{facts.join(" · ")}</small>
          {account.disabled && (
            <span class="bill-marks">
              <span class="mark">Disabled</span>
            </span>
          )}
        </span>
        <Costs monthly={known ? line.monthly : undefined} yearly={known ? line.yearly : undefined} currency={currency} total />
        <Icon name="next" />
      </Link>
      <YearlyOffNote text={line.yearlyOff} />
      {line.bills.length === 0 ? <p class="hint bill-none">No bills yet.</p> : <BillRows bills={line.bills} currency={currency} label={`Bills of ${account.name || "the bill account"}`} />}
      {can && (
        <Link href={`${NEW_BILL}?account=${encodeURIComponent(account.id)}`} class="button wide bill-add">
          <Icon name="plus" /> Add a bill
        </Link>
      )}
    </li>
  );
}
