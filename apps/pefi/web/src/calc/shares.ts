/**
 * Startup Shares: an account whose balance follows from the shares owned and
 * the latest investment round. Share changes buy and sell shares, rounds set
 * what a share is worth, and options buy shares when they are worth more than
 * their strike price.
 *
 * pefigo keeps these numbers as uncertain values, but only ever makes fixed
 * ones of them, whose arithmetic is the plain arithmetic here.
 */
import type { Day } from "./day.ts";
import { fixed, sub, type Config, type Value } from "./uncertain.ts";

/** An investment round: what the company is valued at before the investment, in how many shares, and the money that comes in. */
export interface Round {
  valuation: number;
  preMoneyShares: number;
  investment: number;
}

/** Shares bought, or sold when deltaShares is below zero. */
export interface ShareChange {
  deltaShares: number;
  /** What the shares bought cost. It plays no part in a sale after the Forecast Start: shares are sold at the price per share of the day. */
  totalPrice: number;
  /** The account that pays for a purchase and is paid for a sale. Without one a share change moves no money. */
  cashAccountId?: string | undefined;
}

/** A right to buy shares at the strike price, used on its End Date if a share is worth more then. */
export interface ShareOption {
  shares: number;
  strikePricePerShare: number;
  /** The account that pays the strike price. */
  sourceAccountId: string;
}

/** The valuation and the number of shares after a round. A round without shares issues none. */
export function postMoney(round: Round): { valuation: number; shares: number } {
  const valuation = round.valuation + round.investment;
  if (round.preMoneyShares <= 0) return { valuation, shares: round.preMoneyShares };
  const pricePerShare = round.valuation / round.preMoneyShares;
  return { valuation, shares: round.preMoneyShares + round.investment / pricePerShare };
}

/** The shares someone owns and what they cost per share on average. */
export interface Holding {
  ownedShares: number;
  purchasePricePerShare: number;
}

/**
 * Buys or sells shares, and answers what the shares sold cost at the average
 * price. A purchase averages the cost over the shares then owned. A sale leaves
 * the average as it is.
 *
 * Nothing checks that the shares sold are owned. Selling more leaves a negative
 * number of shares, shares sold that were never owned cost nothing, and a
 * purchase once none are owned starts the average again.
 */
export function changeShares(holding: Holding, deltaShares: number, totalPrice: number): number {
  const had = holding.ownedShares;
  const owned = had + deltaShares;
  let soldCost = 0;
  if (deltaShares > 0 && had > 0) holding.purchasePricePerShare = (holding.purchasePricePerShare * had + totalPrice) / owned;
  else if (deltaShares > 0 && owned > 0) holding.purchasePricePerShare = totalPrice / deltaShares;
  else if (deltaShares > 0) holding.purchasePricePerShare = 0;
  else if (deltaShares < 0 && had > 0) {
    let sold = 0 - deltaShares;
    if (sold > had) sold = had;
    soldCost = holding.purchasePricePerShare * sold;
  }
  holding.ownedShares = owned;
  return soldCost;
}

/** What the share changes dated on or before a day leave owned, applied in the order given. */
export function shareState(changes: readonly (ShareChange & { date: Day })[], asOf: Day): Holding {
  const holding: Holding = { ownedShares: 0, purchasePricePerShare: 0 };
  for (const c of changes) {
    if (c.date <= asOf) changeShares(holding, c.deltaShares, c.totalPrice);
  }
  return holding;
}

/** Value less the tax on its gain over cost. A loss is not taxed, and deducts nothing. */
function afterTax(value: number, cost: number, taxRate: number): number {
  if (cost > value) return value;
  return value - (value - cost) * taxRate;
}

/**
 * What owned shares are worth on a day: their part of the valuation after the
 * discount, less the tax on the gain over what they cost. This is the balance
 * the account's page and the Balance History show. It isn't a number without
 * shares in total.
 */
export function shareBalance(valuation: number, holding: Holding, taxRate: number, totalShares: number, discountFactor: number): number {
  const gross = valuation * ((holding.ownedShares / totalShares) * discountFactor);
  return afterTax(gross, holding.purchasePricePerShare * holding.ownedShares, taxRate);
}

/** An account to pay from or into, as the forecast has it. Money moves once the day's growth is worked out on every account. */
export interface Payer {
  moveAfterGrowth(amount: number, out: boolean): void;
}

/**
 * A Startup Share account while a forecast runs: its shares and valuation,
 * and what is still to happen, by day.
 */
export class StartupShares implements Holding {
  totalShares = 0;
  ownedShares = 0;
  valuation = 0;
  purchasePricePerShare = 0;
  taxRate = 0;
  discountFactor = 1;
  readonly rounds = new Map<Day, Round>();
  /** Share changes and options are applied on their day, in order. */
  readonly shareChanges = new Map<Day, ShareChange[]>();
  readonly options = new Map<Day, ShareOption[]>();

  constructor(start: Partial<Pick<StartupShares, "totalShares" | "ownedShares" | "valuation" | "purchasePricePerShare" | "taxRate" | "discountFactor">> = {}) {
    Object.assign(this, start);
  }

  /** Whether an investment round with shares and a price per share values the account. */
  private hasPricePerShare(): boolean {
    return this.totalShares > 0 && this.valuation > 0;
  }

  /** What a share is worth by the round in force, before the discount: what a share sold brings in. 0 without such a round. */
  pricePerShare(): number {
    return this.hasPricePerShare() ? this.valuation / this.totalShares : 0;
  }

  /** The value of the owned shares after the discount and the tax on the gain. 0 without a round that values them. */
  balance(): number {
    if (!this.hasPricePerShare()) return 0;
    const gross = this.valuation * (this.ownedShares / this.totalShares);
    return afterTax(gross * this.discountFactor, this.purchasePricePerShare * this.ownedShares, this.taxRate);
  }

  /**
   * A day's round, share changes and options, in that order. `account` gives
   * the account of an id, and throws when the forecast has none. Answers
   * whether anything happened: then the account's balance is balance(), and
   * otherwise it stays as it is.
   */
  apply(day: Day, account: (id: string) => Payer): boolean {
    let changed = false;
    const round = this.rounds.get(day);
    // A round without pre-money shares or a price per share is ignored.
    if (round && round.preMoneyShares > 0 && round.valuation > 0) {
      const after = postMoney(round);
      this.totalShares = after.shares;
      this.valuation = after.valuation;
      changed = true;
    }
    for (const change of this.shareChanges.get(day) ?? []) {
      const soldCost = changeShares(this, change.deltaShares, change.totalPrice);
      if (change.cashAccountId) {
        const cash = account(change.cashAccountId);
        if (change.deltaShares > 0) cash.moveAfterGrowth(change.totalPrice, true);
        else if (change.deltaShares < 0) {
          // Sold at the day's price per share, without the discount. The tax on the gain is paid out of what the sale brings in.
          const proceeds = this.pricePerShare() * (0 - change.deltaShares);
          cash.moveAfterGrowth(afterTax(proceeds, soldCost, this.taxRate), false);
        }
      }
      changed = true;
    }
    for (const option of this.options.get(day) ?? []) {
      const source = account(option.sourceAccountId);
      if (this.valuation / this.totalShares > option.strikePricePerShare) {
        const strikeCost = option.strikePricePerShare * option.shares;
        source.moveAfterGrowth(strikeCost, true);
        this.totalShares = this.totalShares + option.shares;
        this.valuation = this.valuation + strikeCost;
        // An option that is used buys its shares for the strike price.
        changeShares(this, option.shares, strikeCost);
        changed = true;
      }
    }
    return changed;
  }
}

/**
 * What a Startup Share account grows by on a day in a forecast (pefigo's
 * StartupGrowth.Apply): after the day's round, share changes and options, its
 * new balance less what it had, `total`. A fixed 0 on a day without any.
 */
export function startupGrowthOfDay(config: Config, shares: StartupShares, day: Day, account: (id: string) => Payer, total: Value): Value {
  return shares.apply(day, account) ? sub(config, fixed(shares.balance()), total) : fixed(0);
}
