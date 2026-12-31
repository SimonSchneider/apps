// A Startup Share account: its own settings, what it holds today and how that
// comes to what it is worth, what it was worth before, and its investment
// rounds, share changes and options.
import type { Row } from "platform/sync/store.ts";
import { dayOf } from "../../calc/day.ts";
import { type StartupShown, startupSharesHistory, startupValued } from "../../calc/plans/index.ts";
import { answer, useHousehold } from "../../model/useHousehold.ts";
import { TimeChart } from "../../ui/charts/TimeChart.tsx";
import { useStore } from "../../ui/context.tsx";
import { PercentField, useFields } from "../../ui/fields/index.ts";
import { amount, num, percent } from "../../ui/format.ts";
import { Card } from "../../ui/widgets.tsx";
import { STARTUP_DEFAULTS, fractionError } from "./checks.ts";
import { Changes } from "./shares/Changes.tsx";
import { Options } from "./shares/Options.tsx";
import { Rounds } from "./shares/Rounds.tsx";
import { price } from "./shares/said.ts";

export function StartupSettings({ account }: { account: Row<"account"> }) {
  const f = useFields(account);
  const [tax, discount] = [f.field("taxRate"), f.field("valuationDiscount")];
  // Left empty, each is pefigo's default again.
  return (
    <>
      <PercentField
        label="Tax rate"
        {...tax}
        value={tax.value ?? STARTUP_DEFAULTS.taxRate}
        optional
        check={(rate) => fractionError("Tax rate", rate ?? STARTUP_DEFAULTS.taxRate)}
        hint="The tax on the gain when the shares are sold."
      />
      <PercentField
        label="Valuation discount"
        {...discount}
        value={discount.value ?? STARTUP_DEFAULTS.valuationDiscount}
        optional
        check={(rate) => fractionError("Valuation discount", rate ?? STARTUP_DEFAULTS.valuationDiscount)}
        hint="How much less than the last round’s valuation the shares are counted at."
      />
    </>
  );
}

/**
 * What the account holds today: pefigo's summary on its form (the shares
 * owned, the shares in total and the average price), and between them how the
 * shares owned come to what the account is worth.
 */
export function StartupHolding({ shares }: { shares: StartupShown | undefined }) {
  const h = useHousehold();
  if (!shares) return null;
  const account = h?.book.account.find((a) => a.id === shares.accountId);
  const valued = h && account ? answer(() => startupValued(h, account.id)).value : undefined;
  const discount = account?.valuationDiscount ?? STARTUP_DEFAULTS.valuationDiscount;
  const tax = account?.taxRate ?? STARTUP_DEFAULTS.taxRate;
  return (
    <dl class="facts shares-summary">
      <dt>Shares owned</dt>
      <dd class="amount">{num(shares.sharesOwned)}</dd>
      <dt>Shares in total</dt>
      <dd class="amount">{num(shares.totalShares)}</dd>
      {h && valued && (
        <>
          <dt>Price per share after the round</dt>
          <dd class="amount">{price(h.book, valued.pricePerShare)}</dd>
          <dt>The shares owned at that price</dt>
          <dd class="amount">{amount(valued.atPrice, h.book.economy.currency || undefined)}</dd>
          <dt>Counted at {percent(discount, 2)} of it</dt>
          <dd class="amount">{amount(valued.afterDiscount, h.book.economy.currency || undefined)}</dd>
          <dt>After {percent(tax, 2)} tax on the gain</dt>
          <dd class="amount">{amount(valued.afterTax, h.book.economy.currency || undefined)}</dd>
        </>
      )}
      <dt>Average price per share</dt>
      {/* pefigo shows it with 10 decimals. */}
      <dd class="amount">{shares.avgPurchasePricePerShare.toFixed(10).replace(".", ",")}</dd>
    </dl>
  );
}

/**
 * The investment rounds, the share changes and the options of a Startup Share
 * account, the three lists of pefigo's account page, and before them what the
 * account was worth on each day one of them is dated.
 */
export function RoundsSharesOptions({ account }: { account: Row<"account">; counts?: { rounds: number; changes: number; options: number } }) {
  const h = useHousehold();
  const store = useStore();
  if (!h) return null;
  const { book } = h;
  const can = store.can("editor", account.scope);
  const history = answer(() => startupSharesHistory(h, account.id)).value ?? [];
  const valued = answer(() => startupValued(h, account.id));
  return (
    <>
      {history.length > 1 && (
        <Card title="What it was worth">
          <TimeChart
            label={`What ${account.name} was worth`}
            mode="lines"
            today={h.today}
            currency={book.economy.currency || undefined}
            series={[{ id: account.id, name: account.name, color: book.accountType.find((t) => t.id === account.accountType)?.color || null, history: history.map((p) => ({ day: dayOf(p.date), value: p.balance })) }]}
          />
          <p class="hint">On each day a round or a share change is dated, up to the day the forecast starts.</p>
        </Card>
      )}
      <Card title="Rounds, shares and options">
        <div class="shares-lists">
          <h3>Investment rounds</h3>
          <Rounds book={book} account={account} can={can} valuing={valued.value?.roundId} />
          <h3>Share changes</h3>
          <Changes book={book} account={account} can={can} />
          <h3>Options</h3>
          <Options book={book} account={account} can={can} />
        </div>
      </Card>
    </>
  );
}
