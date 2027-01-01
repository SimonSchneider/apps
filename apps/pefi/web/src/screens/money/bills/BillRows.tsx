// The Bills of one Bill account, each with what it costs a month and a year
// today, in the Default Currency. The list of Bills and a Bill account's own
// page both show them.
import { Link } from "platform/ui/router.tsx";
import { amount } from "../../../ui/format.ts";
import { Icon } from "../../../ui/widgets.tsx";
import { type BillLine, billStateNames } from "./list.ts";

export const billPlace = (id: string): string => `/money/bills/item/${id}`;

/**
 * What something costs: a month, and under it a year. A dash where it can't
 * be worked out. What isn't charged says when it would cost that.
 */
export function Costs(props: { monthly: number | undefined; yearly: number | undefined; currency: string; total?: boolean; unless?: string }) {
  if (props.monthly === undefined || props.yearly === undefined) {
    return (
      <span class="bill-costs">
        <span class="amount">–</span>
      </span>
    );
  }
  return (
    <span class={`bill-costs${props.total ? " bill-total" : ""}`}>
      <span class="amount">
        {amount(props.monthly, props.currency)}
        <small> a month</small>
      </span>
      <small class="amount">{amount(props.yearly, props.currency)} a year</small>
      {props.unless && <small class="bill-unless">{props.unless}</small>}
    </span>
  );
}

function BillRow({ line, currency }: { line: BillLine; currency: string }) {
  const { bill, shown, state } = line;
  // The link's domain as words. pefigo also showed the site's icon, which meant telling someone else which sites the bills are from.
  const facts = [line.company, line.category?.name, shown?.currentPeriod === "yearly" ? "By the year" : undefined].filter((fact) => fact);
  return (
    <li>
      <Link href={billPlace(bill.id)} class="bill-row">
        <span class="bill-who">
          <span class="bill-name">{bill.name || "No name"}</span>
          {facts.length > 0 && <small>{facts.join(" · ")}</small>}
          {(state !== "active" || line.event) && (
            <span class="bill-marks">
              {state !== "active" && <span class="mark">{billStateNames[state]}</span>}
              {line.event && <span class="mark left-out">{shown && !shown.inBaseline ? `Only if ${line.event.name || "its Event"} happens` : line.event.name || "An Event"}</span>}
            </span>
          )}
        </span>
        {shown?.chargeError ? <span class="bill-costs bill-unknown">What it would charge is unavailable</span> : <Costs monthly={shown?.monthly} yearly={shown?.yearly} currency={currency} unless={shown && shown.inBaseline && !shown.counted ? "if switched on" : undefined} />}
        <Icon name="next" />
      </Link>
    </li>
  );
}

/** The warning that a year of Bills by the year doesn't add up, where the Bill account doesn't pay once a month. Nothing without one. */
export function YearlyOffNote({ text }: { text: string | undefined }) {
  if (text === undefined) return null;
  return (
    <p class="note bill-yearly-off" role="note">
      <Icon name="warning" />
      <span>{text}</span>
    </p>
  );
}

export function BillRows({ bills, currency, label }: { bills: readonly BillLine[]; currency: string; label: string }) {
  return (
    <ul class="bill-rows" aria-label={label}>
      {bills.map((line) => (
        <BillRow key={line.bill.id} line={line} currency={currency} />
      ))}
    </ul>
  );
}
