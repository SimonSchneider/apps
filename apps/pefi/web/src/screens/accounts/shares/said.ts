import type { Book } from "../../../model/book.ts";
import { num, unit } from "../../../ui/format.ts";

/** What one share costs, which needs the decimals that an amount in whole kronor leaves out: `13,20 kr`. */
export function price(book: Pick<Book, "economy">, value: number): string {
  return `${num(value, 2)}\u00a0${unit(book.economy.currency || "SEK")}`;
}

/** `1 000 shares`, `1 share`, `0,5 shares`, with as many decimals as the number has, two at most. */
export function shares(count: number): string {
  const exact = num(count, 2);
  const text = exact.includes(",") ? exact.replace(/0+$/, "").replace(/,$/, "") : exact;
  return `${text}\u00a0${Math.abs(count) === 1 ? "share" : "shares"}`;
}
