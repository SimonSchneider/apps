// Money: what comes in and goes out in a month, and the ways to everything
// that moves it. Payday is first, as it is what someone comes here for most.
import { useMemo } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { Row } from "platform/sync/store.ts";
import { useMedia } from "platform/ui/hooks.ts";
import { Link } from "platform/ui/router.tsx";
import { dateOf } from "../calc/day.ts";
import { type Household, billTotals, chargedDay, payday } from "../calc/plans/index.ts";
import { answer, useHousehold } from "../model/useHousehold.ts";
import { useCurrency } from "../ui/context.tsx";
import { Ring } from "../ui/charts/Ring.tsx";
import { amount, longDate, shortDate } from "../ui/format.ts";
import { Icon, Screen, count } from "../ui/widgets.tsx";
import { budgeted } from "./money/budget/entries.ts";
import { Month, Unworked } from "./money/parts.tsx";
import { readKept } from "./money/payday/kept.ts";
import { listOf } from "./money/transfers/list.ts";

/** From here on the page has two columns, and room for the budget's ring. */
const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 64rem)") : undefined;

export function Money({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const currency = useCurrency();
  const roomy = useMedia(wide!);
  const shown = useMemo(() => h && summaryOf(h, economy.id), [h, economy.id]);
  if (!h || !shown) return null;
  const { book } = h;
  const { list, budget, bills, today } = shown;
  return (
    <Screen title="Money" roomy>
      <div class="money">
        <div class="money-main">
          <Link href="/money/payday" class="card money-payday">
            <span>
              <strong>Payday</strong>
              <small>{today}</small>
            </span>
            <Icon name="next" />
          </Link>
          {list.error !== undefined ? <Unworked what={{ name: "A month’s income and expenses", several: true }} error={list.error} /> : <Month income={list.value.monthlyIncome} expenses={list.value.monthlyExpenses} left={list.value.monthlyLeft} />}
        </div>
        <div class="money-side">
          <nav class="card money-ways" aria-label="Money">
            <ul>
              <Way href="/money/transfers" name="Transfers" text="What moves, and when" figure={list.value && count(list.value.count, "transfer")} />
              <Way href="/money/salaries" name="Salaries" text="Income, net or before tax" figure={count(book.salary.length, "salary", "salaries")} />
              <Way href="/money/bills" name="Bills" text={`${count(book.bill.length, "bill")} in ${count(book.billAccount.length, "bill account")}`} figure={bills !== undefined && <AMonth value={bills} />} />
              <Way href="/money/budget" name="Budget" text="A month by category" figure={budget.value && <AMonth value={budget.value.grandTotal} />} />
              <Way href="/money/cashflows" name="Cashflows" text="Where a month’s money goes" />
            </ul>
          </nav>
          {roomy && budget.value && budget.value.categories.length > 0 && (
            <section class="card money-budget" aria-label="Budget">
              <h2>Monthly budget</h2>
              <Ring label="Budget" parts={budget.value.categories.map((c) => ({ id: c.id, name: c.name, value: c.total, paint: c.paint }))} currency={currency} />
            </section>
          )}
        </div>
      </div>
    </Screen>
  );
}

/** An amount that is a month's, in two short lines. */
function AMonth({ value }: { value: number }) {
  const currency = useCurrency();
  return (
    <>
      {amount(value, currency)}
      <small>a month</small>
    </>
  );
}

/** One of the ways in: where it leads, what it is, and its number if it has one. */
function Way(props: { href: string; name: string; text: string; figure?: ComponentChildren }) {
  return (
    <li>
      <Link href={props.href} class="row-link money-way">
        <span>
          {props.name}
          <small>{props.text}</small>
        </span>
        {props.figure && <span class="amount">{props.figure}</span>}
        <Icon name="next" />
      </Link>
    </li>
  );
}

/** What the page says of the economy today. Each part that can't be worked out says why where its number would be. */
function summaryOf(h: Household, economyId: string) {
  const date = dateOf(h.today);
  const list = answer(() => listOf(h));
  const budget = answer(() => budgeted(h));
  // What the Bills that the Baseline charges come to in a month.
  const bills = answer(() => billTotals(h).monthly).value;
  const day = answer(() => payday(h, h.today, readKept(economyId, date).entered));
  let today: string;
  if (day.error !== undefined) today = "What to move between your accounts on a day";
  else if (day.value.transfers.length > 0) {
    const moves = day.value.moves.length;
    today = `Today, ${longDate(date)}: ${moves === 0 ? "nothing to move between your accounts" : `${count(moves, "move")} between your accounts`}, of ${count(day.value.transfers.length, "transfer")}`;
  } else {
    const next = answer(() => chargedDay(h, h.today, 1)).value;
    today = `Nothing is charged today.${next === undefined ? "" : ` Next: ${shortDate(dateOf(next))}`}`;
  }
  return { list, budget, bills, today };
}
