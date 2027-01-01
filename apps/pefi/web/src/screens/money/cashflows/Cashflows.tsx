// Cashflows: where a month's money goes, between the accounts or between
// their Account Types, as a diagram and as a list.
import { useMemo } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link, navigate, useSearch } from "platform/ui/router.tsx";
import { answer, useHousehold } from "../../../model/useHousehold.ts";
import { useCurrency } from "../../../ui/context.tsx";
import { Cashflow } from "../../../ui/charts/Cashflow.tsx";
import { painted } from "../../../ui/charts/colors.ts";
import { amount } from "../../../ui/format.ts";
import { Screen, count } from "../../../ui/widgets.tsx";
import { moneyPlace } from "../links.ts";
import { Unworked } from "../parts.tsx";
import { type Flows, type GroupBy, flowsOf } from "./flows.ts";

const HERE = "/money/cashflows";

const groupings: { by: GroupBy; name: string; search: string }[] = [
  { by: "account", name: "By account", search: "" },
  { by: "accountType", name: "By account type", search: "?by=type" },
];

export function Cashflows(_: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const currency = useCurrency();
  // The grouping is in the address, so that it stays when the page is loaded again. pefigo starts by account too.
  const by: GroupBy = new URLSearchParams(useSearch()).get("by") === "type" ? "accountType" : "account";
  const shown = useMemo(() => h && answer(() => flowsOf(h, by)), [h, by]);
  if (!h || !shown) return null;
  return (
    <Screen title="Cashflows" back="/money" roomy>
      <div class="views cashflow-by" role="group" aria-label="Group by">
        {groupings.map((g) => (
          <button key={g.by} type="button" aria-pressed={g.by === by} onClick={() => navigate(HERE + g.search, { replace: true })}>
            {g.name}
          </button>
        ))}
      </div>
      {shown.error !== undefined ? (
        <Unworked what={{ name: "The cashflows", several: true }} error={shown.error} />
      ) : shown.value.flows.length === 0 ? (
        <>
          <p class="empty">{shown.value.leftOut.length === 0 ? "No transfer that recurs is active today, so no money flows." : "Every transfer that recurs and is active today is left out, so no money flows here."}</p>
          <LeftOut list={shown.value.leftOut} />
        </>
      ) : (
        <div class="cashflows">
          <section class="card cashflow-picture">
            <h2>A month, as of today</h2>
            {/* Each grouping has a diagram of its own, so that what was picked in one isn't picked in the other. */}
            <Cashflow key={by} label={`Cashflows in a month, ${by === "account" ? "by account" : "by account type"}`} nodes={shown.value.nodes} flows={shown.value.flows} table={false} currency={currency} />
            <LeftOut list={shown.value.leftOut} />
          </section>
          <FlowList list={shown.value.list} />
        </div>
      )}
    </Screen>
  );
}

/** The transfers that aren't in the diagram because they say so, each leading to its page, where the switch is. */
function LeftOut({ list }: { list: Flows["leftOut"] }) {
  if (list.length === 0) return null;
  return (
    <p class="hint">
      {count(list.length, "transfer is", "transfers are")} left out, as {list.length === 1 ? "its page says" : "their pages say"}:{" "}
      {list.map((t, i) => (
        <span key={t.id}>
          {i > 0 && ", "}
          <Link href={moneyPlace.transfer(t.id)}>{t.name || "No name"}</Link>
        </span>
      ))}
      .
    </p>
  );
}

/** Every flow in words: from each node that money leaves, where it goes and for which transfers. */
function FlowList({ list }: { list: Flows["list"] }) {
  const currency = useCurrency();
  return (
    <section class="card cashflow-list" aria-label="Every flow">
      <h2>Every flow</h2>
      {list.map((group) => (
        <div key={group.from} class="cashflow-from" role="group" aria-label={`From ${group.from}`}>
          <h3>
            {group.paint && <span {...painted(group.paint, "swatch")} />}
            <span>From {group.from}</span>
            <span class="amount">{amount(group.total, currency)}</span>
          </h3>
          <ul>
            {group.to.map((flow) => (
              <li key={flow.name}>
                <span class="cashflow-to">
                  <span>to {flow.name}</span>
                  {flow.transfers && <small>{flow.transfers}</small>}
                </span>
                <span class="amount">{amount(flow.amount, currency)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
