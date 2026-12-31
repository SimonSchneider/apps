/**
 * The tax on an ISK, as pefigo's pkg/swe/isk.go works it out: a model that is
 * given the balance and the deposits of every day, and on 1 January answers
 * the tax on the year before.
 */
import { type Day, parts } from "./day.ts";
import { type Config, type Value, add, isZero, mapped } from "./uncertain.ts";

const TAX_RATE = 0.3;

/** A year's parameters: the schablonränta as a fraction, and the tax-free amount. */
export interface IskParams {
  readonly schablonRanta: number;
  readonly fribelopp: number;
}

/** Parameters that apply from a day on, as the yearly parameters are stored. */
export interface IskParamsFrom extends IskParams {
  readonly from: Day;
}

/**
 * The parameters on a day: those of the last row that applies from that day
 * or before, in the order given, and 0 for both before the first.
 */
export function iskParamsOn(rows: readonly IskParamsFrom[]): (day: Day) => IskParams {
  return (day) => {
    let active: IskParams = { schablonRanta: 0, fribelopp: 0 };
    for (const row of rows) if (row.from <= day) active = row;
    return active;
  };
}

/** The quarter of a month, 0 to 3. */
export function quarterOf(month: number): number {
  return month <= 3 ? 0 : month <= 6 ? 1 : month <= 9 ? 2 : 3;
}

export class IskTax {
  private readonly paramsOn: (day: Day) => IskParams;
  // The balance of the last day seen in each quarter of the year so far, and the year's deposits.
  private quarters: (Value | undefined)[] = [undefined, undefined, undefined, undefined];
  private deposits: Value | undefined = undefined;
  private seen = false;

  constructor(paramsOn: (day: Day) => IskParams) {
    this.paramsOn = paramsOn;
  }

  /**
   * Takes in a day's balance and deposits. On 1 January it answers the tax on
   * the year before, as a mapped value, and undefined on every other day and
   * on the first day it sees. The tax counts only what it saw of the year.
   */
  apply(config: Config, day: Day, balance: Value, dayDeposits: Value | undefined): Value | undefined {
    const date = parts(day);
    let tax: Value | undefined;
    if (date.month === 1 && date.day === 1 && this.seen) {
      tax = this.tax(day);
      this.quarters = [undefined, undefined, undefined, undefined];
      this.deposits = undefined;
    }
    // 1 January's own deposits and balance count for the new year.
    if (!isZero(dayDeposits)) {
      this.deposits = isZero(this.deposits) ? dayDeposits : add(config, this.deposits!, dayDeposits!);
    }
    this.quarters[quarterOf(date.month)] = balance;
    this.seen = true;
    return tax;
  }

  private tax(newYearsDay: Day): Value {
    const quarters = this.quarters;
    const deposits = isZero(this.deposits) ? undefined : this.deposits;
    // The parameters of the year that is taxed.
    const { schablonRanta, fribelopp } = this.paramsOn(newYearsDay - 1);
    const sources = [...quarters, deposits].filter((v) => v !== undefined);
    return mapped(sources, (s) => {
      // The tax-free amount comes off every quarter's balance, not once off the year.
      let underlag = 0;
      for (const quarter of quarters) {
        const above = (quarter === undefined ? 0 : s.sample(quarter)) - fribelopp;
        underlag += above < 0 ? 0 : above;
      }
      underlag = (underlag + (deposits === undefined ? 0 : s.sample(deposits))) / 4;
      const tax = underlag * schablonRanta * TAX_RATE;
      return tax <= 0 ? 0 : tax;
    });
  }
}
