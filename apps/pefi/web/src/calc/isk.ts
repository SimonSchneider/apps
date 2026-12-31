/**
 * The tax on an ISK: a model that is given the balance and the deposits of
 * every day, and on 1 January answers the tax on the year before.
 *
 * By Skatteverket's rule, the kapitalunderlag is a fourth of what the account
 * was worth at the start of each quarter and of what was paid in during the
 * year. The tax-free amount (the skattefria grundnivån) comes off it once, and
 * the tax is 30 % of the schablonränta on what is left.
 *
 * pefigo's pkg/swe/isk.go counts another way, which is kept behind
 * `iskByQuarterEnd` (../ways.ts): the balance at the end of each quarter, and
 * the tax-free amount off each of the four.
 */
import { type Day, fromParts, parts } from "./day.ts";
import { type Config, type Value, add, isZero, mapped } from "./uncertain.ts";
import type { Ways } from "./ways.ts";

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

/** What an account was worth when a quarter started: on 1 January, April, July or October, before anything of that day. */
export interface QuarterStart {
  readonly day: Day;
  readonly balance: Value;
}

/** The first days of the quarters of a day's year that are before the day. */
export function quartersBefore(day: Day): Day[] {
  const year = parts(day).year;
  return [1, 4, 7, 10].map((month) => fromParts(year, month, 1)).filter((first) => first < day);
}

/** Whether a quarter starts on the day: 1 January, April, July and October. */
function startsQuarter(day: Day): boolean {
  const date = parts(day);
  return date.day === 1 && date.month % 3 === 1;
}

export class IskTax {
  private readonly paramsOn: (day: Day) => IskParams;
  private readonly byQuarterEnd: boolean;
  // The year so far, a balance for each quarter: what the account was worth when the quarter started,
  // or for pefigo the balance of the last day seen in it. And the year's deposits.
  private quarters: (Value | undefined)[] = [undefined, undefined, undefined, undefined];
  private deposits: Value | undefined = undefined;
  private seen = false;
  /** What 31 December ended with, which the next year starts with: kept apart until the old year is taxed. */
  private carried: Value | undefined = undefined;

  constructor(paramsOn: (day: Day) => IskParams, ways: Pick<Ways, "iskByQuarterEnd">) {
    this.paramsOn = paramsOn;
    this.byQuarterEnd = ways.iskByQuarterEnd;
  }

  /**
   * What the account is worth when the first day starts, before `apply` is
   * given that day: a quarter that starts on it counts this. And `earlier`,
   * what it was worth at the start of the quarters of that year that began
   * before the day, for whoever knows: without them the first year is taxed
   * as if the account had been empty then. What was paid in before the day
   * isn't known to anyone here, so the first year's deposits are only those
   * from the day on. pefigo's way has no use for any of it.
   */
  open(day: Day, balance: Value, earlier: readonly QuarterStart[] = []): void {
    if (this.byQuarterEnd) return;
    const year = parts(day).year;
    for (const quarter of earlier) {
      const date = parts(quarter.day);
      if (quarter.day < day && date.year === year && startsQuarter(quarter.day)) this.quarters[quarterOf(date.month)] = quarter.balance;
    }
    if (startsQuarter(day)) this.quarters[quarterOf(parts(day).month)] = balance;
  }

  /**
   * Takes in a day's balance, as it is when the day is over, and its
   * deposits. On 1 January it answers the tax on the year before, as a mapped
   * value, and undefined on every other day and on the first day it sees.
   * The tax counts only what it saw of the year: a quarter whose start it
   * didn't see counts as 0.
   */
  apply(config: Config, day: Day, balance: Value, dayDeposits: Value | undefined): Value | undefined {
    const date = parts(day);
    let tax: Value | undefined;
    if (date.month === 1 && date.day === 1) {
      if (this.seen) {
        tax = this.tax(day);
        this.quarters = [undefined, undefined, undefined, undefined];
        this.deposits = undefined;
      }
      if (this.carried !== undefined) this.quarters[0] = this.carried;
      this.carried = undefined;
    }
    // 1 January's own deposits count for the new year, and for pefigo its balance too.
    if (!isZero(dayDeposits)) {
      this.deposits = isZero(this.deposits) ? dayDeposits : add(config, this.deposits!, dayDeposits!);
    }
    if (this.byQuarterEnd) this.quarters[quarterOf(date.month)] = balance;
    else if (startsQuarter(day + 1)) {
      // What a day ends with is what the next one starts with, before its transfers and growth.
      const next = parts(day + 1).month;
      if (next === 1) this.carried = balance;
      else this.quarters[quarterOf(next)] = balance;
    }
    this.seen = true;
    return tax;
  }

  private tax(newYearsDay: Day): Value {
    const quarters = this.quarters;
    const deposits = isZero(this.deposits) ? undefined : this.deposits;
    // The parameters of the year that is taxed.
    const { schablonRanta, fribelopp } = this.paramsOn(newYearsDay - 1);
    const sources = [...quarters, deposits].filter((v) => v !== undefined);
    if (!this.byQuarterEnd) {
      return mapped(sources, (s) => {
        let sum = 0;
        for (const quarter of quarters) sum += quarter === undefined ? 0 : s.sample(quarter);
        sum += deposits === undefined ? 0 : s.sample(deposits);
        // The tax-free amount comes off the kapitalunderlag, once.
        const above = sum / 4 - fribelopp;
        const tax = (above < 0 ? 0 : above) * schablonRanta * TAX_RATE;
        return tax <= 0 ? 0 : tax;
      });
    }
    return mapped(sources, (s) => {
      // pefigo takes the tax-free amount off every quarter's balance, not once off the year.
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
