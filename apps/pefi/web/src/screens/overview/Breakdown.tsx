// The Overview's two breakdowns: what the accounts hold by Account Type, and
// what a month costs by category.
import { useMemo } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { type Household, accountTypeGroups, budget } from "../../calc/plans/index.ts";
import { answer } from "../../model/useHousehold.ts";
import { paint } from "../../ui/charts/colors.ts";
import { Ring, type RingPart } from "../../ui/charts/Ring.tsx";
import { paintOf } from "../../ui/fields/index.ts";
import { Icon, count } from "../../ui/widgets.tsx";
import { typePaint } from "./chart.ts";

/** pefigo's color of a category that isn't there anymore. */
const NO_COLOR = "#999999";

/**
 * The Account Types by what their accounts hold, the largest first, as on
 * pefigo's dashboard: a type whose accounts add up to nothing is left out,
 * and so are the accounts without a type.
 */
export function ByType({ h }: { h: Household }) {
  const parts = useMemo(
    (): RingPart[] =>
      accountTypeGroups(h)
        .filter((group) => group.totalBalance !== 0)
        .map((group) => ({ id: group.accountTypeId, name: group.name, value: group.totalBalance, paint: typePaint(h.book, group.accountTypeId), items: group.chart.map((account) => ({ name: account.name, value: account.balance })) })),
    [h],
  );
  const types = new Set(h.book.accountType.map((type) => type.id));
  const without = h.book.account.filter((account) => account.accountType === null || !types.has(account.accountType)).length;
  if (parts.length === 0 && without === 0) return null;
  return (
    <section class="card overview-ring" aria-label="By account type">
      <h2>By account type</h2>
      {parts.length > 0 ? <Ring label="Above zero" parts={parts} currency={h.book.economy.currency || undefined} /> : <p class="hint">No account type has accounts that hold anything yet.</p>}
      {without > 0 && (
        <p class="hint">
          {count(without, "account")} without an account type {without === 1 ? "isn’t" : "aren’t"} counted here. <Link href="/balances/accounts">Accounts</Link>
        </p>
      )}
    </section>
  );
}

/** The Budget of a month by category, with what each consists of, and the way to the Budget itself. */
export function MonthlyBudget({ h }: { h: Household }) {
  const worked = useMemo(() => answer(() => budget(h)), [h]);
  const parts = useMemo(
    (): RingPart[] =>
      (worked.value?.categories ?? []).map((category) => {
        const row = h.book.category.find((c) => c.id === category.categoryId);
        return {
          id: category.categoryId || "gone",
          name: category.name || "A category that is gone",
          value: category.total,
          paint: row ? paintOf(h.book.category, row) : paint(0, NO_COLOR),
          items: category.items.map((item) => ({ name: item.name, value: item.amount })),
        };
      }),
    [h, worked],
  );
  return (
    <section class="card overview-ring" aria-label="Monthly budget">
      <h2>Monthly budget</h2>
      {worked.error !== undefined ? (
        <p class="field-error" role="alert">
          {worked.error.includes("isn't on this device yet") ? "The budget can’t be added up yet: a gross Salary needs a tax table from Skatteverket, and it isn’t on this device." : `The budget can’t be worked out: ${worked.error}`}
        </p>
      ) : parts.length > 0 ? (
        <Ring label="Budget" parts={parts} currency={h.book.economy.currency || undefined} />
      ) : (
        <p class="hint">Nothing is budgeted yet: a transfer, a salary, a bill or an account’s interest counts once it has a category.</p>
      )}
      <Link href="/money/budget" class="row-link overview-more">
        <span>Open the Budget</span>
        <Icon name="next" />
      </Link>
    </section>
  );
}
