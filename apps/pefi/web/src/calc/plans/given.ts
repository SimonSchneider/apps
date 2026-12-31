/**
 * What the numbers are worked out from that isn't in the Book: the day it is,
 * Skatteverket's tax data and the exchange rates. And the settings of the
 * forecast, which are in the Book's economy.
 */
import type { Book } from "../../model/book.ts";
import { type AnsweredTaxData, type TaxAnswers, taxDataFrom } from "../../tax/answers.ts";
import type { Day } from "../day.ts";
import { patternError } from "../pattern.ts";
import type { TaxData } from "../tax.ts";
import { type Ways, waysOf } from "../ways.ts";

export interface Given {
  /** The day it is. Never read from a clock here. */
  readonly today: Day;
  readonly tax: TaxData;
  /** What one of a currency costs in the Default Currency, by its code. A Bill Amount in a currency that isn't here can't be charged. */
  readonly rates: Readonly<Record<string, number>>;
  /** Whether to count as pefigo did (`ways.ts`). Without it, as pefi does. Read it with `waysOf`. */
  readonly ways?: Ways | undefined;
}

/** A Given that can be sent to a Web Worker: the tax data as the answers the device has. */
export interface PlainGiven {
  readonly today: Day;
  readonly tax: TaxAnswers;
  readonly rates: Readonly<Record<string, number>>;
  readonly ways?: Ways | undefined;
}

/** A Given made of the answers the device has. Its tax data lists what a calculation asked for that wasn't among them. */
export interface AnsweredGiven extends Given {
  readonly tax: AnsweredTaxData;
}

export function givenOf(plain: PlainGiven): AnsweredGiven {
  return { today: plain.today, tax: taxDataFrom(plain.tax, waysOf(plain)), rates: plain.rates, ways: plain.ways };
}

/** The exchange rates that are stored in a Book, by currency. */
export function ratesOf(book: Book): Record<string, number> {
  const rates: Record<string, number> = {};
  for (const row of book.rate) if (row.rate !== null) rates[row.currency] = row.rate;
  return rates;
}

export const DEFAULT_CURRENCY = "SEK";

export function defaultCurrency(book: Book): string {
  return book.economy.currency === "" ? DEFAULT_CURRENCY : book.economy.currency;
}

export interface ForecastSettings {
  /** How many samples a run of the Dashboard Forecast takes. */
  readonly samples: number;
  /** The date pattern of the days the Dashboard Forecast reports. */
  readonly interval: string;
  /** The date pattern of the days a forecast may start on. */
  readonly startDays: string;
}

export const DEFAULT_SAMPLES = 10000;
export const DEFAULT_INTERVAL = "*-01-01";
export const DEFAULT_START_DAYS = "*-*-*";
export const MIN_SAMPLES = 100;
export const MAX_SAMPLES = 100000;

/** The stored settings, each at its default when it isn't stored. They aren't checked here. */
export function forecastSettings(book: Book): ForecastSettings {
  const e = book.economy;
  return {
    samples: e.forecastSamples ?? DEFAULT_SAMPLES,
    interval: e.forecastInterval === "" ? DEFAULT_INTERVAL : e.forecastInterval,
    startDays: e.forecastStartDays === "" ? DEFAULT_START_DAYS : e.forecastStartDays,
  };
}

/** Why the Dashboard Forecast can't be run with these settings, or undefined when it can. */
export function settingsError(settings: ForecastSettings): string | undefined {
  const errors: string[] = [];
  if (settings.samples < MIN_SAMPLES || settings.samples > MAX_SAMPLES) errors.push(`samples ${settings.samples} is not within ${MIN_SAMPLES}–${MAX_SAMPLES}`);
  const interval = patternError("Forecast Interval", settings.interval);
  if (interval !== undefined) errors.push(interval);
  const startDays = patternError("Forecast Start Days", settings.startDays);
  if (startDays !== undefined) errors.push(startDays);
  return errors.length === 0 ? undefined : errors.join("\n");
}
