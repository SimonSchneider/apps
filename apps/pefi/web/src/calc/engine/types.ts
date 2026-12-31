/**
 * What a forecast is run on, and what it answers. The input is what pefigo's
 * loadForecast hands to finance.RunForecast: the accounts as they are on the
 * Forecast Start, and the Transfer Schedule. It holds functions (a mapped
 * amount, such as a gross salary's net pay), so it is built where the
 * forecast runs, not sent there.
 */
import type { Day } from "../day.ts";
import type { GrowthModel } from "../growth.ts";
import type { IskParamsFrom } from "../isk.ts";
import type { Config, Value } from "../uncertain.ts";
import type { Ways } from "../ways.ts";

export interface ForecastInput {
  /** The Forecast Start: the first day that is run. */
  readonly start: Day;
  /** The day after the last one. */
  readonly end: Day;
  /** The date pattern of the days that are reported. */
  readonly interval: string;
  /** In pefigo's order, by name and ID. Where pefigo leaves an order to chance, this one is used. */
  readonly accounts: readonly AccountInput[];
  /** The Transfer Schedule, in its order. A day's transfers run by priority, and those of one priority in this order. */
  readonly transfers: readonly TransferInput[];
  /** Whether to count as pefigo did. Without it, as pefi does. Read it with `waysOf`. */
  readonly ways?: Ways | undefined;
}

/** pefigo's finance.Entity. */
export interface AccountInput {
  readonly id: string;
  /** Recorded balances, by day. The account starts at the last one on or before the Forecast Start, or at 0. */
  readonly snapshots: readonly SnapshotInput[];
  /** A transfer into the account moves no more than what is missing up to this, and nothing when the account is above it. */
  readonly upperLimit?: Value;
  readonly growth?: GrowthInput;
  /** When the growth is paid out. Without it, it is added to the balance every day. */
  readonly cashFlow?: CashFlowInput;
  readonly tax?: TaxInput;
}

export interface SnapshotInput {
  readonly day: Day;
  readonly balance: Value;
}

export type GrowthInput = PeriodGrowthInput | StartupGrowthInput;

/** An account's growth models. On a day the one that starts last applies. */
export interface PeriodGrowthInput {
  readonly kind: "models";
  readonly models: readonly GrowthModel[];
}

/**
 * A Startup Share account as it is on the Forecast Start, and what happens to
 * it later, by day (pefigo's finance.StartupGrowth).
 */
export interface StartupGrowthInput {
  readonly kind: "startup";
  readonly totalShares: Value;
  readonly ownedShares: Value;
  readonly valuation: Value;
  readonly taxRate: Value;
  readonly discountFactor: Value;
  readonly purchasePricePerShare: Value;
  /** Of two rounds on one day, the later in the list counts. */
  readonly rounds: readonly RoundInput[];
  /** Applied on their day, in this order. */
  readonly shareChanges: readonly ShareChangeInput[];
  readonly options: readonly OptionInput[];
}

export interface RoundInput {
  readonly day: Day;
  readonly preMoneyValuation: Value;
  readonly preMoneyShares: Value;
  readonly investment: Value;
}

/** Buys shares, with a positive deltaShares, or sells them. */
export interface ShareChangeInput {
  readonly day: Day;
  readonly deltaShares: Value;
  /** What the shares bought cost. It plays no part in a sale. */
  readonly totalPrice: Value;
  /** The account that pays for a purchase and receives a sale. "" for none: then no money moves. */
  readonly cashAccountId: string;
}

export interface OptionInput {
  /** The day the option ends, on which it is exercised if the shares are worth more than the strike price. */
  readonly day: Day;
  readonly strikePricePerShare: Value;
  readonly numShares: Value;
  readonly sourceAccountId: string;
}

export interface CashFlowInput {
  /** The date pattern of the days the growth is paid on. */
  readonly frequency: string;
  /** The account it is paid to. "" for the account itself. */
  readonly destinationId: string;
}

export type TaxInput =
  /**
   * quarterStarts: what the account held at the start of the quarters of the
   * forecast's first year that began before the forecast, which only its
   * recorded balances can say. Without one, such a quarter counts as 0. Only
   * Skatteverket's rule asks for them.
   */
  | { readonly kind: "isk"; readonly params: readonly IskParamsFrom[]; readonly quarterStarts?: readonly SnapshotInput[] | undefined }
  /** Any other model. create is called once for every run of the account, since a model keeps state. */
  | { readonly kind: "custom"; readonly create: () => TaxModel };

/** pefigo's finance.TaxModel: given every day's balance and deposits, it answers what to take from the balance, or undefined for nothing. */
export interface TaxModel {
  /** Told once, before the first day: what the account holds when that day starts. pefigo's models aren't told. */
  open?(day: Day, balance: Value): void;
  /** The balance is the day's last: after its transfers and growth. */
  apply(config: Config, day: Day, balance: Value, dayDeposits: Value): Value | undefined;
}

/** pefigo's finance.TransferTemplate. */
export interface TransferInput {
  readonly id: string;
  /** "" or an unknown ID is the outside world: income has no source and an expense no destination. */
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly amount: { readonly kind: "fixed"; readonly amount: Value } | { readonly kind: "percent"; readonly percent: number };
  /** A lower number runs earlier in the day. */
  readonly priority: number;
  readonly recurrence: string;
  /** Charged from this day. */
  readonly from: Day;
  /** Up to, but not on, this day. null for no end. */
  readonly to: Day | null;
  readonly enabled: boolean;
}

/** One line of the result: the sum of some accounts, such as those of one Account Type. */
export interface SeriesInput {
  readonly id: string;
  /** Added up in this order. */
  readonly accountIds: readonly string[];
}

/**
 * How uncertain values are carried through time. "paths" follows each sample
 * as one future from the first day to the last. "redraw" is pefigo's way:
 * every operation draws its samples again from the pool of the day before.
 */
export type Mode = "paths" | "redraw";

export interface ForecastOptions {
  readonly mode: Mode;
  /** How many futures, or samples. */
  readonly samples: number;
  /** The same seed gives the same forecast, on every device. */
  readonly seed: number;
  /** What to report. Without it, every account on its own. */
  readonly series?: readonly SeriesInput[];
  /** The shares of outcomes to report the bounds of, each from 0 to 1: [0.1, 0.9] for the band around 80 %. Without any, only means. */
  readonly quantiles?: readonly number[];
  /** Called for every transfer that is charged, in order, in the first chunk of paths only. */
  readonly onTransfer?: (fromAccountId: string, toAccountId: string, day: Day, amount: Value) => void;
}

export interface ForecastResult {
  /** The reported days, in order. */
  readonly days: readonly Day[];
  readonly series: readonly SeriesResult[];
  /** How many of the futures are in the result so far. In redraw mode all of them are, from the first reported day on. */
  readonly samples: number;
  /** How many of the days have their numbers. The others are NaN. */
  readonly reported: number;
  readonly done: boolean;
}

export interface SeriesResult {
  readonly id: string;
  /** The mean on each of days. */
  readonly mean: Float64Array;
  /** For each of the quantiles asked for, its value on each of days. */
  readonly quantiles: readonly Float64Array[];
}
