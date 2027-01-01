/**
 * Where pefi counts differently from pefigo, the app it replaces.
 *
 * pefi was first made to give pefigo's numbers exactly, and the reference
 * (`testdata/reference`) still holds every calculation against them. Since
 * then its owner has changed some of pefigo's ways, one at a time. Each is a
 * switch here, named after what pefigo does: on, the calculation is pefigo's,
 * and off, it is pefi's.
 *
 * `PEFI` is how the app counts. `PEFIGO` has every switch on, and is what the
 * tests against the reference run with, so that everything around a changed
 * way is still proven to be as it was.
 *
 * To change another of pefigo's ways: add a switch, on in both, put pefi's
 * way behind it, turn it off in `PEFI`, and prove the new way with a test
 * whose numbers are worked out by hand.
 */
import type { Day } from "./day.ts";

export interface Ways {
  /**
   * A transfer into an account that is already above its upper limit turns
   * negative, so that the money over the limit flows back to where the
   * transfer comes from. Off: such a transfer moves nothing.
   */
  readonly overLimitFlowsBack: boolean;
  /**
   * The tax on an ISK counts the balance at the end of each quarter, and takes
   * the tax-free amount off every quarter's balance. Off: Skatteverket's rule,
   * the balance at the start of each quarter and the year's deposits, a
   * fourth of their sum, less the tax-free amount once.
   */
  readonly iskByQuarterEnd: boolean;
  /**
   * What Försäkringskassan pays in a month of full parental leave is the net
   * pay as it is. Off: it is taxed.
   */
  readonly fullLeaveUntaxed: boolean;
  /**
   * A tax rate that ends in ,50 has the Tax Table above it: 31,50 has table
   * 32. Off: the one below, as Skatteverket says (32,50 is table 32, and
   * 32,51 table 33).
   */
  readonly halfRateRoundsUp: boolean;
  /**
   * The budget counts a recurring Transfer Template in full every month,
   * also one that is charged once a year. Off: its share of a month.
   */
  readonly budgetCountsEveryCharge: boolean;
  /**
   * Cashflows leaves out every Transfer Template with "Matkort" in its name.
   * Off: those that say so themselves (`transfer.noCashflow`).
   */
  readonly cashflowsSkipMatkort: boolean;
  /**
   * What to move between two accounts on a payday is the exact sum, such as
   * 3 087,10. Off: the nearest whole number, as people move whole kronor.
   */
  readonly movesHaveFractions: boolean;
  /**
   * A recorded balance is what the account held before its day's transfers,
   * so a forecast starts on that day and makes them. Off: it is what the
   * account held after them, and a forecast starts the day after.
   */
  readonly balanceBeforeTransfers: boolean;
}

export const PEFIGO: Ways = {
  overLimitFlowsBack: true,
  iskByQuarterEnd: true,
  fullLeaveUntaxed: true,
  halfRateRoundsUp: true,
  budgetCountsEveryCharge: true,
  cashflowsSkipMatkort: true,
  movesHaveFractions: true,
  balanceBeforeTransfers: true,
};

export const PEFI: Ways = {
  overLimitFlowsBack: false,
  iskByQuarterEnd: false,
  fullLeaveUntaxed: false,
  halfRateRoundsUp: false,
  budgetCountsEveryCharge: false,
  cashflowsSkipMatkort: false,
  movesHaveFractions: false,
  balanceBeforeTransfers: false,
};

/** The ways to count by: pefi's, unless something says otherwise. */
export function waysOf(given: { readonly ways?: Ways | undefined }): Ways {
  return given.ways ?? PEFI;
}

/** The last day whose balances, rounds and share changes are in what a forecast starts from: the day itself in pefigo, and the day before in pefi. */
export function heldUpTo(ways: Ways, start: Day): Day {
  return ways.balanceBeforeTransfers ? start : start - 1;
}
