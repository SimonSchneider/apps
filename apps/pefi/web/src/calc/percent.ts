/**
 * Percentages. A field takes 15, and 0.15 is stored: the fraction.
 */
import { formatFixed, formatFloat, parseFloat64, trimSpace } from "./gonum.ts";

/** The fraction of a percentage as typed: 15 is 0.15, and nothing is 0. Throws for what isn't a number. */
export function parsePercent(text: string): number {
  const s = trimSpace(text);
  if (s === "") return 0;
  const percent = parseFloat64(s);
  if (percent === null || !Number.isFinite(percent)) throw new Error(`"${s}" is not a percentage, such as 12.5`);
  // The point is moved in the text. Dividing by 100 gives 0.9990000000000001 for 99.9.
  return Number(`${formatFloat(percent)}e-2`);
}

/** The percentage of a fraction, as parsePercent reads it back: 0.15 is 15. At most 10 decimals, which drops what multiplying by 100 adds: 0.07 is 7, not 7.000000000000001. */
export function formatPercent(fraction: number): string {
  const text = formatFixed(fraction * 100, 10);
  if (!text.includes(".")) return text; // not a number, or infinite
  const short = text.replace(/0+$/, "").replace(/\.$/, "");
  return short === "-0" ? "0" : short;
}
