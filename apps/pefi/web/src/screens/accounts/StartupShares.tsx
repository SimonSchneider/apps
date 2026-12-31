// A Startup Share account: its own settings, what it holds today, and the
// place for its investment rounds, share changes and options.
import type { Row } from "platform/sync/store.ts";
import type { StartupShown } from "../../calc/plans/index.ts";
import { PercentField, useFields } from "../../ui/fields/index.ts";
import { num } from "../../ui/format.ts";
import { Card } from "../../ui/widgets.tsx";
import { STARTUP_DEFAULTS, fractionError } from "./checks.ts";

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

/** What the account holds today, as pefigo's summary on its form. */
export function StartupHolding({ shares }: { shares: StartupShown | undefined }) {
  if (!shares) return null;
  return (
    <dl class="facts">
      <dt>Shares owned</dt>
      <dd class="amount">{num(shares.sharesOwned)}</dd>
      <dt>Shares in total</dt>
      <dd class="amount">{num(shares.totalShares)}</dd>
      <dt>Average price per share</dt>
      {/* pefigo shows it with 10 decimals. */}
      <dd class="amount">{shares.avgPurchasePricePerShare.toFixed(10).replace(".", ",")}</dd>
    </dl>
  );
}

/**
 * Where the investment rounds, the share changes and the options of a Startup
 * Share account go: the three lists of pefigo's account page. They aren't
 * built yet. Whoever builds them puts them here, in place of the text.
 */
export function RoundsSharesOptions(props: { account: Row<"account">; counts: { rounds: number; changes: number; options: number } }) {
  const { rounds, changes, options } = props.counts;
  return (
    <Card title="Rounds, shares and options">
      <p class="hint" data-place="rounds-shares-options" data-account={props.account.id}>
        The investment rounds, the shares bought and sold, and the options can’t be changed here yet. This account has {rounds} {rounds === 1 ? "round" : "rounds"}, {changes}{" "}
        {changes === 1 ? "share change" : "share changes"} and {options} {options === 1 ? "option" : "options"}, which count as they are.
      </p>
    </Card>
  );
}
