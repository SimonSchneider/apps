// The Overview: what the economy is worth, how that went and where it is
// heading, and the ways to what one does most. pefigo's Dashboard.
import { useMemo } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { type Household, budget, netWorth } from "../calc/plans/index.ts";
import { answer, useHousehold } from "../model/useHousehold.ts";
import { useStore } from "../ui/context.tsx";
import { amount } from "../ui/format.ts";
import { Screen } from "../ui/widgets.tsx";
import { ByType, MonthlyBudget } from "./overview/Breakdown.tsx";
import { WorthChart } from "./overview/WorthChart.tsx";

export function Overview({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const can = useStore().can("editor", economy.id);
  if (!h) return null;
  if (h.book.account.length === 0) {
    return (
      <Screen title="Overview">
        <div class="empty start">
          <p>Nothing to see yet. Add your accounts and what they hold, and this is where their worth, its history and the forecast are.</p>
          {can && (
            <Link href="/balances/accounts/new" class="button primary">
              Add an account
            </Link>
          )}
          {can && (
            <Link href="/more/import" class="button">
              Import from pefigo
            </Link>
          )}
        </div>
      </Screen>
    );
  }
  // Without a balance, and without a round of startup shares, there is no history and nothing to forecast.
  const recorded = h.book.balance.length > 0 || h.book.round.length > 0;
  return (
    <Screen title="Overview" roomy>
      <div class="overview">
        <Sums h={h} />
        {recorded ? (
          <WorthChart h={h} />
        ) : (
          <section class="card overview-chart overview-unrecorded">
            <p>No balance is recorded yet. Record what your accounts hold today, and the history and the forecast start here.</p>
            <Link href="/balances" class="button primary">
              Record balances
            </Link>
          </section>
        )}
        <ByType h={h} />
        <MonthlyBudget h={h} />
      </div>
    </Screen>
  );
}

/** pefigo's four numbers, and the two things one comes here to do. */
function Sums({ h }: { h: Household }) {
  const worth = useMemo(() => answer(() => netWorth(h)), [h]);
  const monthly = useMemo(() => answer(() => budget(h).grandTotal), [h]);
  const currency = h.book.economy.currency || undefined;
  const shown = (value: number | undefined) => (value === undefined ? "–" : amount(value, currency));
  return (
    <section class="card overview-sums" aria-label="Net worth">
      <dl>
        <div class="overview-worth">
          <dt>Net worth</dt>
          <dd class="figure amount">{shown(worth.value?.total)}</dd>
        </div>
        <div>
          <dt>Assets</dt>
          <dd class="amount">{shown(worth.value?.assets)}</dd>
        </div>
        <div>
          <dt>Liabilities</dt>
          <dd class="amount">{shown(worth.value?.liabilities)}</dd>
        </div>
        <div>
          <dt>Monthly budget</dt>
          <dd class="amount">{shown(monthly.value)}</dd>
        </div>
      </dl>
      {worth.error !== undefined && (
        <p class="field-error" role="alert">
          The balances couldn’t be added up: {worth.error}
        </p>
      )}
      <div class="overview-actions">
        <Link href="/balances" class="button primary">
          Record balances
        </Link>
        <Link href="/money/payday" class="button">
          Payday
        </Link>
      </div>
    </section>
  );
}
