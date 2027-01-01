// The Budget: what a month costs by category, as a ring and as a list of
// every entry, each leading to what is behind it. Read-only, as in pefigo.
import { useMemo, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { answer, useHousehold } from "../../../model/useHousehold.ts";
import { useCurrency } from "../../../ui/context.tsx";
import { Cashflow } from "../../../ui/charts/Cashflow.tsx";
import { painted } from "../../../ui/charts/colors.ts";
import { Ring, type RingPart } from "../../../ui/charts/Ring.tsx";
import { amount, percent } from "../../../ui/format.ts";
import { Icon, Screen, count } from "../../../ui/widgets.tsx";
import { flowsOf } from "../cashflows/flows.ts";
import { Unworked } from "../parts.tsx";
import { type Category, type Entry, budgeted } from "./entries.ts";

export function Budget(_: { economy: Row<"economy"> }) {
  const currency = useCurrency();
  const h = useHousehold();
  const [picked, setPicked] = useState<string | null>(null);
  const shown = useMemo(() => h && answer(() => budgeted(h)), [h]);
  // pefigo's budget ends with the cashflows by Account Type.
  const flows = useMemo(() => h && answer(() => flowsOf(h, "accountType")), [h]);
  if (!h || !shown) return null;
  if (shown.error !== undefined) {
    return (
      <Screen title="Budget" back="/money">
        <Unworked what={{ name: "The budget" }} error={shown.error} />
      </Screen>
    );
  }
  const { categories, grandTotal } = shown.value;
  const parts: RingPart[] = categories.map((c) => ({ id: c.id, name: c.name, value: c.total, paint: c.paint }));
  const only = categories.find((c) => c.id === picked);
  return (
    <Screen title="Budget" back="/money" roomy>
      {categories.length === 0 ? (
        <div class="empty">
          <p>Nothing is in the budget yet. It has every transfer, salary and bill that recurs and has a category, each by what it comes to in a month, and the interest of the accounts that have one.</p>
          <Link href="/more/categories" class="button">
            Categories
          </Link>
        </div>
      ) : (
        <>
          <div class="budget">
            <section class="card budget-total" aria-label="Monthly budget">
              <div class="budget-sums">
                <h2>A month, as of today</h2>
                <p class="figure amount">{amount(grandTotal, currency)}</p>
                <p class="hint">In {count(categories.length, "category", "categories")}</p>
                {categories.some((c) => c.entries.some((e) => e.shared)) && <p class="hint">What isn’t charged once a month counts by its share of a month: a twelfth of what it is charged in the twelve months from this one.</p>}
              </div>
              <Ring label="Budget" parts={parts} selected={picked} onSelect={setPicked} currency={currency} />
            </section>
            <div class="budget-list">
              {only && (
                <p class="only">
                  Only {only.name}.{" "}
                  <button type="button" class="text-button" onClick={() => setPicked(null)}>
                    Show every category
                  </button>
                </p>
              )}
              {(only ? [only] : categories).map((category) => (
                <CategoryCard key={category.id} category={category} />
              ))}
            </div>
          </div>
          {/* After the two columns, not in them: what stays in view next to the list must not follow the page over this. */}
          {flows?.value && flows.value.flows.length > 0 && (
            <section class="card budget-flows">
              <h2>Transfers, by account type</h2>
              <Cashflow label="Cashflows in a month, by account type" nodes={flows.value.nodes} flows={flows.value.flows} />
              <Link href="/money/cashflows?by=type" class="row-link">
                <span>Cashflows</span>
                <Icon name="next" />
              </Link>
            </section>
          )}
        </>
      )}
    </Screen>
  );
}

function CategoryCard({ category }: { category: Category }) {
  const currency = useCurrency();
  return (
    <section class="card budget-category" aria-label={category.name}>
      <h2>
        <span {...painted(category.paint, "swatch")} /> <span>{category.name}</span>
        <small>{percent(category.share, category.share < 0.1 ? 1 : 0)}</small>
        <span class="amount">{amount(category.total, currency)}</span>
      </h2>
      <ul>
        {category.entries.map((entry, i) => (
          <li key={i}>
            <EntryRow entry={entry} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function EntryRow({ entry }: { entry: Entry }) {
  const currency = useCurrency();
  const inside = (
    <>
      <span class="budget-what">
        <span>{entry.name}</span>
        <span class="mark">{entry.kind}</span>
        {entry.shared && (
          <small>
            {amount(entry.shared.charge, currency)} {entry.shared.when}: {entry.shared.times} in twelve months
          </small>
        )}
      </span>
      <span class="amount">{amount(entry.amount, currency)}</span>
      {entry.href !== undefined && <Icon name="next" />}
    </>
  );
  return entry.href !== undefined ? (
    <Link href={entry.href} class="budget-entry">
      {inside}
    </Link>
  ) : (
    <div class="budget-entry">{inside}</div>
  );
}
