// What several of Money's screens show: a month's income and expenses, and
// the reason in place of numbers that can't be worked out.
import type { ComponentChildren } from "preact";
import { useCurrency } from "../../ui/context.tsx";
import { amount, signedAmount } from "../../ui/format.ts";
import { Icon } from "../../ui/widgets.tsx";

/** Why a screen has no numbers, such as a Gross Salary without tax tables or a Bill in a currency without a rate. */
export function Unworked(props: { what: string; error: string }) {
  return (
    <p class="note" role="alert">
      <Icon name="warning" />
      <span>
        {props.what} can’t be worked out: {props.error}
      </span>
    </p>
  );
}

/** A month of the transfers that recur, as of today: what is left of the income after the expenses. */
export function Month(props: { income: number; expenses: number; left: number; children?: ComponentChildren }) {
  const currency = useCurrency();
  return (
    <section class="card money-month" aria-label="A month">
      <h2>Left of a month</h2>
      <p class={`figure amount${props.left < 0 ? " down" : ""}`}>{amount(props.left, currency)}</p>
      <dl class="facts">
        <dt>Income</dt>
        <dd class="amount up">{signedAmount(props.income, currency)}</dd>
        <dt>Expenses</dt>
        <dd class="amount down">{signedAmount(0 - props.expenses, currency)}</dd>
        {props.children}
      </dl>
    </section>
  );
}
