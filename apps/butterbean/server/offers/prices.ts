// What things ordinarily cost, from Primat. Its free plan is small, and offers
// go first.
import { DAY, HOUR, type Store } from "../../../../server/store.ts";
import type { KnownPrices, Product } from "../../web/src/offers/regular.ts";
import { Refused, type Client } from "./client.ts";
import { failFeed, readFeed, saveFeed } from "./feeds.ts";
import { PAGE, PRODUCTS, type Primat } from "./primat.ts";
import { CHECK_EVERY, RETRY_FAILED, RETRY_REFUSED, type Source } from "./service.ts";

/**
 * Where prices are kept among the feeds, by name. It's no chain. The number
 * goes up when the prices kept so far should be read again.
 */
const FEED = "prices3";
/** Ordinary prices change slowly. */
export const PRICES_LIFE = 120 * DAY;
/** A large recipe collection. */
const MAX_WAITING = 2000;
/** How many names a step looks up, each with up to two requests. */
export const PER_STEP = 15;
/** Reading a name takes up to two searches. */
export const ROWS_PER_NAME = 2 * PRODUCTS;
/** That many rows a day stay unused, for whatever else the key is used for. */
export const SPARE_ROWS = 200;
/** A store's offers, if we haven't read them before. */
export const UNKNOWN_OFFERS = 1500;

/** The rest of the day's rows are for offers. */
class Spent extends Error {}

type Chosen = () => { source: Source; branches: string[]; known: Set<string> }[];

export class Prices {
  private readonly store: Store;
  private readonly client: Client;
  private readonly primat: Primat;
  private readonly chosen: Chosen;
  /** The names that were asked for, in order. */
  private readonly waiting = new Set<string>();
  /** Of the day's rows, what prices may still use for sure. */
  private rows = 0;
  private rowsDay = 0;
  private pausedUntil = 0;

  constructor(store: Store, client: Client, primat: Primat, chosen: Chosen) {
    this.store = store;
    this.client = client;
    this.primat = primat;
    this.chosen = chosen;
  }

  /** Unknown names are missing from the answer. It also says whether any have to be read. */
  of(names: string[]): { known: Record<string, KnownPrices>; asked: boolean } {
    const now = this.client.time.now();
    const known: [string, KnownPrices][] = [];
    let asked = false;
    for (const name of names) {
      if (!/^[\p{L}\d][\p{L}\d %&'’.-]{0,59}$/u.test(name)) continue;
      const { data, fetchedAt, retryAt } = readFeed<Product[]>(this.store, FEED, name);
      if (data) known.push([name, { products: data, fetchedAt }]);
      if (now <= fetchedAt + PRICES_LIFE || now <= retryAt) continue;
      if (this.waiting.size < MAX_WAITING) this.waiting.add(name);
      asked = true;
    }
    return { known: Object.fromEntries(known), asked };
  }

  /** Reads what it may for now, up to a number of names. Returns how long to wait before the next step. */
  async step(): Promise<number> {
    if (this.client.time.now() < this.pausedUntil) return CHECK_EVERY;
    for (let i = 0; i < PER_STEP; i++) {
      try {
        if (!(await this.readNext())) return CHECK_EVERY;
      } catch (err) {
        if (!(err instanceof Spent)) console.warn("couldn't read prices", String(err));
        // Offers may have been read in an hour, or the day's rows may be used up.
        const pause = err instanceof Spent ? HOUR : err instanceof Refused ? RETRY_FAILED : CHECK_EVERY;
        this.pausedUntil = this.client.time.now() + pause;
        return CHECK_EVERY;
      }
    }
    return 0;
  }

  /** Reads the prices of the name that has waited the longest. Returns whether there was one. */
  private async readNext(): Promise<boolean> {
    const [name] = this.waiting;
    if (name === undefined) return false;
    const { store, client, primat } = this;
    const now = client.time.now();
    const today = Math.floor(now / DAY); // in UTC, as Primat's days are
    if (this.rowsDay !== today) this.rows = 0;
    if (this.rows < ROWS_PER_NAME) {
      // It's cheaper to assume the worst for each name, and to ask Primat what
      // is really left once that's used up.
      this.rows = (await primat.rowsLeft(client)) - this.rowsForOffers(now) - SPARE_ROWS;
      this.rowsDay = today;
      if (this.rows < ROWS_PER_NAME) {
        this.rows = 0;
        throw new Spent();
      }
    }
    this.rows -= ROWS_PER_NAME;
    // One store of each chain.
    const stores = this.chosen().flatMap(({ source, branches, known }) => branches.filter((id) => known.has(id)).slice(0, 1).map((id) => `${source.chain}:${id}`));
    try {
      let found = await primat.products(client, name, stores);
      if (found.length === 0 && stores.length > 0) found = await primat.products(client, name, []);
      saveFeed(store, FEED, name, found, now); // finding nothing is an answer too
    } catch (err) {
      if (err instanceof Refused) throw err;
      console.warn("couldn't read prices", name, String(err));
      failFeed(store, FEED, name, now + RETRY_REFUSED);
    }
    this.waiting.delete(name);
    return true;
  }

  /** How many rows the offers that are still to be read today will take. */
  rowsForOffers(now: number): number {
    const tomorrow = (Math.floor(now / DAY) + 1) * DAY;
    let rows = 0;
    for (const { source, branches } of this.chosen()) {
      for (const id of branches) {
        const { data, fetchedAt, retryAt } = readFeed<unknown[] | null>(this.store, source.chain, id);
        if (retryAt >= tomorrow) continue;
        const next = data === undefined ? now : source.due!(fetchedAt);
        if (next >= tomorrow) continue;
        // Early on a Monday, and once more later.
        const times = data !== undefined && source.due!(Math.max(next, now)) < tomorrow ? 2 : 1;
        rows += data?.length ? times * (Math.trunc((data.length * 5) / 4) + PAGE) : UNKNOWN_OFFERS; // some weeks have more
      }
    }
    return rows;
  }
}
