import type { Offer } from "../../web/src/offers/offers.ts";

/** Writes an amount as Swedish shops do: "45 kr", "49,90 kr". */
const formatKronor = (n: number): string => `${Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")} kr`;

/** Writes "45 kr/st" or "2 för 45 kr". */
export const formatDeal = (price: number, count: number, unit: string): string => (count > 1 ? `${count} för ${formatKronor(price)}` : `${formatKronor(price)}/${unit}`);

export const toOre = (kronor: number): number => Math.round(kronor * 100) / 100;

/** Reads a comparison price such as "90kr/kg" or "17,09 kr/l". A range means several products, so it gives nothing. */
export function parseCompare(text = ""): { compare?: number; comparePer?: string } {
  const m = /^(\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?)\s*(?:kr|:-)?\s*\/\s*(kg|liter|l|st)\b/.exec(text.trim());
  return m ? { compare: Number(m[1]!.replace(/[ \u00a0]/g, "").replace(",", ".")), comparePer: m[2] === "liter" ? "l" : m[2]! } : {};
}

/** An offer without what the website doesn't say. */
export const known = (offer: { [K in keyof Offer]: Offer[K] | undefined }): Offer => Object.fromEntries(Object.entries(offer).filter(([, value]) => value)) as unknown as Offer;

const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "medium" });

/** The time in Sweden, as if it were UTC. */
export const inSweden = (time: number): Date => new Date(`${clock.format(time).replace(" ", "T")}Z`);

/** The reverse of inSweden. */
export function fromSweden(time: number): number {
  const guess = time - (inSweden(time).getTime() - time);
  return time - (inSweden(guess).getTime() - guess);
}

/** "2026-12-24" */
export const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
