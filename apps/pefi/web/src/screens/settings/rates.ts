// Exchange rates: what one unit of another currency costs in the economy's
// own. They are fetched from Frankfurter, which has the European Central
// Bank's, by the browser, as pefigo's server fetched them
// (pkg/currency/currency.go), and written through the store, so that every
// device converts a bill the same way, and offline too.
//
// A rate that was fetched has the day it is of. One that was typed by hand has
// no day, and is never replaced by a fetched one unless someone asks.
import type { Row, Store } from "platform/sync/store.ts";
import { currencies, parseRates } from "../../calc/currency.ts";
import { rateId } from "../../model/ids.ts";

export const RATE_SERVER = "https://api.frankfurter.dev/v1";

/** The currencies that need a rate: all but the economy's own. */
export function foreign(own: string): string[] {
  return currencies.map((c) => c.code).filter((code) => code !== own);
}

/** The address that has the latest rate from one currency to another, as pefigo asks for it. */
export function rateUrl(from: string, to: string): string {
  return `${RATE_SERVER}/latest?${new URLSearchParams({ base: from, symbols: to })}`;
}

export interface Fetched {
  rate: number;
  /** The day the rate is of, or "" if the answer doesn't say. */
  date: string;
}

/** Why rates couldn't be fetched, in words for the person. */
export class RateError extends Error {}

/** What the rate server answered, as a rate to a currency: {"base":"EUR","date":"2026-12-30","rates":{"SEK":11.47}}. */
export function readAnswer(answer: string, to: string): Fetched {
  let rates: Record<string, number>;
  try {
    rates = parseRates(answer);
  } catch {
    throw new RateError("The rate server’s answer couldn’t be read.");
  }
  const rate = rates[to];
  // pefigo takes any number. A rate of nothing, or below, would turn every bill in the currency into nothing.
  if (rate === undefined || !(rate > 0)) throw new RateError(`The rate server’s answer has no rate to ${to}.`);
  const day = (JSON.parse(answer) as { date?: unknown } | null)?.date;
  return { rate, date: typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) ? day : "" };
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

/** The latest rate from one currency to another. Throws a RateError that says why not. */
export async function fetchRate(from: string, to: string, fetcher: Fetch = fetch, online: () => boolean = () => navigator.onLine): Promise<Fetched> {
  if (!online()) throw new RateError("This device is offline.");
  let answer: string;
  try {
    const response = await fetcher(rateUrl(from, to));
    if (!response.ok) throw new RateError(`The rate server answered with an error (${response.status}).`);
    answer = await response.text();
  } catch (err) {
    if (err instanceof RateError) throw err;
    // A browser says the same when there is no network as when it isn't allowed to read the answer.
    throw new RateError("The rate server couldn’t be reached, or this browser wasn’t allowed to read its answer.");
  }
  return readAnswer(answer, to);
}

/** The stored rate of a currency in an economy, if there is one. */
export function storedRate(store: Store, economyId: string, currency: string): Row<"rate"> | undefined {
  return store.get("rate", rateId(economyId, currency));
}

/** Writes a rate, if it is another one than is stored. Its id follows from the currency, so two devices write the same one. */
export function putRate(store: Store, economyId: string, currency: string, rate: number, date: string): void {
  const stored = storedRate(store, economyId, currency);
  if (stored && stored.rate === rate && stored.date === date) return;
  store.put("rate", rateId(economyId, currency), economyId, { currency, rate, date });
}

/**
 * Has the economy count in another currency. Every stored rate was in the old
 * one, so until new ones are fetched, they are worked out from the old ones
 * where there are any, and the others are taken away. A rate that is worked
 * out is of the earlier day of the two it is made of, so that it is fetched
 * again, unless both were typed by hand.
 */
export function countIn(store: Store, economy: Row<"economy">, own: string, currency: string): void {
  if (currency === own) return;
  const old = (code: string) => (code === own ? 1 : (storedRate(store, economy.id, code)?.rate ?? undefined));
  const toNew = old(currency);
  const dayOfNew = storedRate(store, economy.id, currency)?.date ?? "";
  store.batch(() => {
    store.update(economy, { currency });
    for (const code of [own, ...foreign(own)]) {
      const stored = storedRate(store, economy.id, code);
      const rate = old(code);
      if (code !== currency && rate !== undefined && toNew) {
        const days = [dayOfNew, stored?.date ?? ""].filter((day) => day !== "").sort();
        store.put("rate", rateId(economy.id, code), economy.id, { currency: code, rate: rate / toNew, date: days[0] ?? "" });
      } else if (stored) store.remove(stored);
    }
  });
}

export interface Refreshed {
  /** The currencies whose rate was fetched. */
  fetched: string[];
  /** Why the others weren't, if any weren't. */
  failed: string | undefined;
  /** The currencies whose rate wasn't. */
  unfetched: string[];
}

/**
 * Fetches the rates of the currencies that the economy doesn't count in, and
 * stores them. With `only`, just those that are asked for. One that fails
 * leaves its stored rate as it is, as in pefigo: the last one fetched goes on
 * counting.
 */
export async function refreshRates(store: Store, economy: Row<"economy">, own: string, only?: (currency: string, stored: Row<"rate"> | undefined) => boolean, fetcher?: Fetch, online?: () => boolean): Promise<Refreshed> {
  const wanted = foreign(own).filter((code) => !only || only(code, storedRate(store, economy.id, code)));
  const results = await Promise.allSettled(wanted.map((code) => fetchRate(code, own, fetcher, online)));
  const fetched: string[] = [];
  const unfetched: string[] = [];
  let failed: string | undefined;
  store.batch(() => {
    results.forEach((result, i) => {
      if (result.status === "fulfilled") {
        putRate(store, economy.id, wanted[i]!, result.value.rate, result.value.date);
        fetched.push(wanted[i]!);
      } else {
        unfetched.push(wanted[i]!);
        failed ??= result.reason instanceof RateError ? result.reason.message : "The rates couldn’t be fetched.";
      }
    });
  });
  return { fetched, failed, unfetched };
}

/** Which rates weren't fetched: "The rates" when none was, and else the currencies by name, "The rate of GBP". */
export function unfetchedSaid(which: readonly string[], all: number): string {
  if (which.length === 0 || which.length >= all) return "The rates";
  return which.length === 1 ? `The rate of ${which[0]}` : `The rates of ${which.slice(0, -1).join(", ")} and ${which.at(-1)}`;
}

/** Whether a rate should be fetched without being asked: there is none, or it was fetched and is of an earlier day. Never one that was typed by hand. */
export function stale(stored: Row<"rate"> | undefined, today: string): boolean {
  if (!stored || stored.rate === null) return true;
  return stored.date !== "" && stored.date < today;
}
