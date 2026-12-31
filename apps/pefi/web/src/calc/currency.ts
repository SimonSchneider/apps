/**
 * The currencies an amount can be in, and converting one to the Default
 * Currency by an exchange rate. How pefigo shows an amount is in shown.ts.
 */

export interface Currency {
  code: string;
  name: string;
  /** How pefigo shows an amount in it, as a Go format: "%.0f kr". */
  format: string;
}

/** In the order they are listed. */
export const currencies: readonly Currency[] = [
  { code: "EUR", name: "Euro", format: "€%.0f" },
  { code: "SEK", name: "Swedish Krona", format: "%.0f kr" },
  { code: "USD", name: "United States Dollar", format: "$%.0f" },
  { code: "GBP", name: "British Pound", format: "£%.0f" },
];

/** The currency of a code, exactly as written: SEK, not sek. */
export function currency(code: string): Currency | undefined {
  return currencies.find((c) => c.code === code);
}

/** An amount in another currency. The rate is how much of that one of this is. */
export function convert(amount: number, rate: number): number {
  return amount * rate;
}

/**
 * The rates in the rate server's answer, by currency code:
 * {"base":"EUR","rates":{"SEK":11.47}}. An answer without rates has none.
 * Throws when it isn't JSON, or isn't of that form.
 */
export function parseRates(answer: string): Record<string, number> {
  const data: unknown = JSON.parse(answer);
  if (data === null) return {};
  if (typeof data !== "object" || Array.isArray(data)) throw new Error("the rate server's answer is not an object");
  let rates: Record<string, number> = {};
  for (const [key, value] of Object.entries(data)) {
    // Go's JSON takes Rates and RATES for rates too, and reads them all into one.
    if (key.toUpperCase() !== "RATES") continue;
    if (value === null) {
      rates = {};
      continue;
    }
    if (typeof value !== "object" || Array.isArray(value)) throw new Error("the rates in the rate server's answer are not an object");
    for (const [code, rate] of Object.entries(value)) {
      // A number too large for JSON.parse is infinite, where Go gives an error. A rate of null is 0 in Go.
      if (rate !== null && (typeof rate !== "number" || !Number.isFinite(rate))) throw new Error(`the rate of ${code} in the rate server's answer is not a number`);
      rates[code] = rate ?? 0;
    }
  }
  return rates;
}
