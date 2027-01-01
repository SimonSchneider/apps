// What several of Money's screens show: a month's income and expenses, and
// the reason in place of numbers that can't be worked out.
import type { ComponentChildren } from "preact";
import { type Unworked as UnworkedWhat, problemOf } from "../../forecast/said.ts";
import { ProblemNote, useOffline } from "../../forecast/Status.tsx";
import { useHousehold } from "../../model/useHousehold.ts";
import { useCurrency } from "../../ui/context.tsx";
import { amount, signedAmount } from "../../ui/format.ts";
import { missingTax } from "./salaries/tax.ts";

/**
 * Why a screen has no numbers, such as a Gross Salary without tax tables or a
 * Bill in a currency without a rate: in plain words, with the way to where it
 * is put right, as a forecast says it. `what` is what can't be worked out.
 */
export function Unworked({ what, error }: { what: UnworkedWhat; error: string }) {
  const h = useHousehold();
  const offline = useOffline();
  // What the calculation that failed asked of Skatteverket and didn't get. It has run by now.
  const missing = h ? missingTax(h) : [];
  // Trying again asks Skatteverket, and the screen works it out anew when the answer has come: so only what waits for it can be tried again.
  return <ProblemNote class="unworked" problem={problemOf(error, missing, offline, what)} onRetry={missing.length > 0 ? () => {} : undefined} />;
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
