/**
 * A Startup Share account while a forecast runs: pefigo's
 * finance.StartupGrowth. Its balance is the value of the shares owned, by the
 * latest investment round, after the discount and the tax on the gain. It
 * changes on the days of rounds, share changes and options.
 */
import type { Day } from "../day.ts";
import { type Config, type Value, add, div, fixed, mean, mul, sub } from "../uncertain.ts";
import type { OptionInput, RoundInput, ShareChangeInput, StartupGrowthInput } from "./types.ts";

const ZERO = fixed(0);

/**
 * The other accounts of the forecast, as a growth model reaches them. account
 * fails for an ID that isn't one. What it answers pays an amount into that
 * account, or out of it, once the day's growth is worked out on every account.
 */
export interface OtherAccounts {
  account(id: string): (amount: Value, out: boolean) => void;
}

export class StartupGrowth {
  private totalShares: Value;
  private ownedShares: Value;
  private valuation: Value;
  private purchasePricePerShare: Value;
  private readonly taxRate: Value;
  private readonly discountFactor: Value;
  private readonly rounds = new Map<Day, RoundInput>();
  private readonly shareChanges = new Map<Day, ShareChangeInput[]>();
  private readonly options = new Map<Day, OptionInput[]>();

  constructor(input: StartupGrowthInput) {
    this.totalShares = input.totalShares;
    this.ownedShares = input.ownedShares;
    this.valuation = input.valuation;
    this.purchasePricePerShare = input.purchasePricePerShare;
    this.taxRate = input.taxRate;
    this.discountFactor = input.discountFactor;
    for (const round of input.rounds) this.rounds.set(round.day, round);
    for (const change of input.shareChanges) push(this.shareChanges, change.day, change);
    for (const option of input.options) push(this.options, option.day, option);
  }

  /** Whether anything is dated on the day. On any other day the account grows by nothing. */
  changesOn(day: Day): boolean {
    return this.rounds.has(day) || this.shareChanges.has(day) || this.options.has(day);
  }

  /** What the account's balance changes by on the day, given what it is. */
  apply(config: Config, day: Day, total: Value, others: OtherAccounts): Value {
    let changed = false;
    const round = this.rounds.get(day);
    // A round without pre-money shares or a price per share is ignored.
    if (round !== undefined && mean(round.preMoneyShares) > 0 && mean(round.preMoneyValuation) > 0) {
      const pricePerShare = div(config, round.preMoneyValuation, round.preMoneyShares);
      const issued = div(config, round.investment, pricePerShare);
      this.totalShares = add(config, round.preMoneyShares, issued);
      this.valuation = add(config, round.preMoneyValuation, round.investment);
      changed = true;
    }
    for (const change of this.shareChanges.get(day) ?? []) {
      const soldCost = this.changeShares(config, change.deltaShares, change.totalPrice);
      if (change.cashAccountId !== "") {
        const move = others.account(change.cashAccountId);
        const delta = mean(change.deltaShares);
        if (delta > 0) {
          move(change.totalPrice, true);
        } else if (delta < 0) {
          // Sold at the day's price per share, without the valuation discount. The tax on the gain comes out of it.
          const proceeds = mul(config, this.pricePerShare(config), sub(config, ZERO, change.deltaShares));
          move(this.afterTax(config, proceeds, soldCost), false);
        }
      }
      changed = true;
    }
    for (const option of this.options.get(day) ?? []) {
      const move = others.account(option.sourceAccountId);
      // Not pricePerShare: without a round this divides by 0 shares, as pefigo does.
      const price = div(config, this.valuation, this.totalShares);
      if (mean(price) > mean(option.strikePricePerShare)) {
        const strikeCost = mul(config, option.strikePricePerShare, option.numShares);
        move(strikeCost, true);
        this.totalShares = add(config, this.totalShares, option.numShares);
        this.valuation = add(config, this.valuation, strikeCost);
        // An exercised option buys its shares for the strike price.
        this.changeShares(config, option.numShares, strikeCost);
        changed = true;
      }
    }
    return changed ? sub(config, this.balance(config), total) : ZERO;
  }

  /**
   * Buys shares for totalPrice, or sells them, and answers what the shares
   * sold had cost. A purchase averages the cost over the shares then owned.
   * Nothing checks that shares sold are owned: those never owned cost nothing.
   */
  private changeShares(config: Config, deltaShares: Value, totalPrice: Value): Value {
    const had = this.ownedShares;
    const owned = add(config, had, deltaShares);
    let soldCost: Value = ZERO;
    const delta = mean(deltaShares);
    if (delta > 0 && mean(had) > 0) {
      this.purchasePricePerShare = div(config, add(config, mul(config, this.purchasePricePerShare, had), totalPrice), owned);
    } else if (delta > 0 && mean(owned) > 0) {
      this.purchasePricePerShare = div(config, totalPrice, deltaShares);
    } else if (delta > 0) {
      this.purchasePricePerShare = ZERO;
    } else if (delta < 0 && mean(had) > 0) {
      let sold = sub(config, soldCost, deltaShares);
      if (mean(sold) > mean(had)) sold = had;
      soldCost = mul(config, this.purchasePricePerShare, sold);
    }
    this.ownedShares = owned;
    return soldCost;
  }

  /** value less the tax on its gain over cost. A loss is not taxed, and deducts nothing. */
  private afterTax(config: Config, value: Value, cost: Value): Value {
    if (mean(cost) > mean(value)) return value;
    return sub(config, value, mul(config, sub(config, value, cost), this.taxRate));
  }

  private hasPricePerShare(): boolean {
    return mean(this.totalShares) > 0 && mean(this.valuation) > 0;
  }

  /** What a share sold brings in: its worth by the round in force, before the discount. 0 without such a round. */
  private pricePerShare(config: Config): Value {
    return this.hasPricePerShare() ? div(config, this.valuation, this.totalShares) : ZERO;
  }

  /** The value of the shares owned after the discount and the tax on the gain. 0 without a round with shares and a price. */
  balance(config: Config): Value {
    if (!this.hasPricePerShare()) return ZERO;
    const fractionOwned = div(config, this.ownedShares, this.totalShares);
    const discounted = mul(config, mul(config, this.valuation, fractionOwned), this.discountFactor);
    return this.afterTax(config, discounted, mul(config, this.purchasePricePerShare, this.ownedShares));
  }
}

function push<T>(map: Map<Day, T[]>, day: Day, item: T): void {
  const list = map.get(day);
  if (list === undefined) map.set(day, [item]);
  else list.push(item);
}
