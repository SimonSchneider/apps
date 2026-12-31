/**
 * How pefigo shows numbers. They are here to compare a screen with pefigo's.
 * pefi's own way of showing amounts is in ui/format.ts.
 */
import type { Currency } from "./currency.ts";
import { round, toInt64 } from "./gonum.ts";

/** A number rounded to a whole one, a half away from zero, with a comma between thousands: 1,234,568. */
export function formatWithThousands(value: number): string {
  // What doesn't fit in 64 bits shows as the smallest number that does, as in pefigo.
  const n = toInt64(round(value));
  return (n < 0n ? "-" : "") + grouped(n < 0n ? -n : n, ",");
}

/** An amount in a currency, rounded to a whole number: €1,235, or 1 235 kr with no-break spaces and a real minus sign. */
export function formatAmount(currency: Currency, value: number): string {
  const swedish = currency.code === "SEK";
  const rounded = round(value);
  let number: string;
  if (Number.isNaN(rounded)) number = swedish ? "¤¤¤" : "NaN";
  else {
    const digits = Number.isFinite(rounded) ? grouped(BigInt(Math.abs(rounded)), swedish ? "\u00a0" : ",") : "∞";
    number = (rounded < 0 ? (swedish ? "\u2212" : "-") : "") + digits;
  }
  return currency.format.replace("%.0f", number);
}

function grouped(n: bigint, separator: string): string {
  return n.toString().replace(/\B(?=(\d{3})+$)/g, separator);
}
