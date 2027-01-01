// Keeps the current discounts of every store that somebody's list uses, and the
// ordinary prices of what's in people's recipes.
import type { Work } from "../../../../server/app.ts";
import { NotFound } from "../../../../server/errors.ts";
import { DAY, HOUR, MINUTE, type Store } from "../../../../server/store.ts";
import type { Branch, BranchOffers, Offer } from "../../web/src/offers/offers.ts";
import { Closed, Refused, type Client } from "./client.ts";
import { chosenBranches, failFeed, readFeed, saveFeed } from "./feeds.ts";
import type { Primat } from "./primat.ts";
import { Prices } from "./prices.ts";

/**
 * Reads the website of one chain. Sources only fetch through the client, and
 * throw rather than guess when a page isn't as expected.
 */
export interface Source {
  /** A key of chains in web/src/lists.ts. */
  chain: string;
  /** Who to thank for the offers, which has to show. */
  credit?: string;
  /** The chain's stores, with ids of at most 50 characters. One with the same offers everywhere has just one. */
  branches(client: Client): Promise<Branch[]>;
  offers(client: Client, branch: string): Promise<Offer[]>;
  /** When to read a branch again, if not daily. */
  due?(read: number): number;
  /** Whether the day's offers are there when they're due. */
  isReady?(client: Client, branch: string): Promise<boolean>;
}

/** How often to look for something that is due. */
export const CHECK_EVERY = 15 * MINUTE;
const BRANCHES_LIFE = 30 * DAY;
/** So that it's read daily, a bit earlier every time if need be. */
const OFFERS_LIFE = 20 * HOUR;
/** Less than CHECK_EVERY, so that every check may ask. */
const ASK_READY = 10 * MINUTE;
export const RETRY_FAILED = 6 * HOUR;
export const RETRY_REFUSED = DAY;

export class Service implements Work {
  private readonly store: Store;
  private readonly client: Client;
  private readonly sources: Source[];
  /** Has the next step come soon, when somebody asks for what has to be read first. */
  private readonly wake: () => void;
  readonly prices: Prices | undefined;
  /** Asked for, in case the list hasn't synced yet: branches by chain, with "" for the chain's list of them. */
  private readonly wanted = new Map<string, Set<string>>();
  /** When a source last wasn't ready, as there can be many steps in a row. */
  private readonly unready = new Map<string, number>();

  /** With Primat, there are ordinary prices too. */
  constructor(store: Store, client: Client, sources: Source[], wake: () => void, primat?: Primat) {
    this.store = store;
    this.client = client;
    this.sources = sources;
    this.wake = wake;
    this.prices = primat && new Prices(store, client, primat, () => this.chosen());
  }

  private source(chain: string): Source {
    const source = this.sources.find((s) => s.chain === chain);
    if (!source) throw new NotFound();
    return source;
  }

  /** A chain's branches. If they haven't been read yet there are none, and they're read soon. */
  branches(chain: string): Branch[] {
    this.source(chain);
    const branches = this.known(chain);
    if (branches.length === 0) this.want(chain, "");
    return branches;
  }

  private known(chain: string): Branch[] {
    return readFeed<Branch[]>(this.store, chain, "").data ?? [];
  }

  private want(chain: string, branch: string): void {
    this.wanted.set(chain, (this.wanted.get(chain) ?? new Set()).add(branch));
    this.wake();
  }

  /** What was last read, which is read soon if it never was. */
  offers(chain: string, branch: string): BranchOffers {
    const { credit } = this.source(chain);
    if (!this.branches(chain).some((b) => b.id === branch)) throw new NotFound();
    const { data, fetchedAt, retryAt } = readFeed<Offer[] | null>(this.store, chain, branch);
    if (!data) this.want(chain, branch);
    return { offers: data ?? [], fetchedAt: fetchedAt || null, failing: !!retryAt, ...(credit && { credit }) };
  }

  /** What is known about the prices of each name. The rest is read when the day's share allows. */
  pricesOf(names: string[]): ReturnType<Prices["of"]>["known"] {
    if (!this.prices) throw new NotFound();
    const { known, asked } = this.prices.of(names);
    if (asked) this.wake();
    return known;
  }

  /** Reads one list of offers, or a few prices. */
  async step(): Promise<number> {
    for (const source of this.sources) if (await this.refresh(source)) return 0;
    return (await this.prices?.step()) ?? CHECK_EVERY;
  }

  /** Reads one thing that is due from a chain, if anybody uses it. Returns whether there was any. */
  private async refresh(source: Source): Promise<boolean> {
    const { store, client } = this;
    const { chain } = source;
    const wanted = this.wanted.get(chain);
    const branches = new Set([...chosenBranches(store, chain), ...(wanted ?? [])]);
    if (branches.size === 0) return false;
    if (await this.read(chain, "", (read) => read + BRANCHES_LIFE, () => source.branches(client))) return true;
    const known = new Set(this.known(chain).map((b) => b.id));
    for (const id of branches) {
      if (!known.has(id)) continue; // an id from a user mustn't end up in a request
      const read = await this.read(chain, id, source.due ?? ((read) => read + OFFERS_LIFE), async () => {
        await this.checkReady(source, id);
        return source.offers(client, id);
      });
      wanted?.delete(id);
      if (read) return true;
    }
    return false;
  }

  /** It's better to wait for a branch's new offers, unless there are no earlier ones to show meanwhile. */
  private async checkReady(source: Source, branch: string): Promise<void> {
    if (!source.isReady || !readFeed(this.store, source.chain, branch).data) return;
    const key = `${source.chain} ${branch}`;
    const now = this.client.time.now();
    if (now - (this.unready.get(key) ?? 0) >= ASK_READY) {
      if (await source.isReady(this.client, branch)) return;
      this.unready.set(key, this.client.time.now());
    }
    throw new Closed("the new offers aren't there yet");
  }

  /** Reads something if it's due, and says whether it was. If that fails, it's tried again later. */
  private async read(chain: string, branch: string, due: (read: number) => number, fetch: () => Promise<unknown[]>): Promise<boolean> {
    const { time } = this.client;
    const { fetchedAt, retryAt } = readFeed(this.store, chain, branch);
    if (time.now() < retryAt || (fetchedAt && time.now() < due(fetchedAt))) return false;
    try {
      const found = await fetch();
      // More likely a changed website than a store without any offers.
      if (found.length === 0) throw new Error("found nothing");
      console.info("read offers", chain, branch, found.length);
      saveFeed(this.store, chain, branch, found, time.now());
    } catch (err) {
      if (err instanceof Closed) return false; // the next check may be at the right time
      console.warn("couldn't read offers", chain, branch, String(err));
      failFeed(this.store, chain, branch, time.now() + (err instanceof Refused ? RETRY_REFUSED : RETRY_FAILED));
    }
    return true;
  }

  /** The branches that people have chosen, and that exist, for each chain that we read through Primat. */
  private chosen(): { source: Source; branches: string[]; known: Set<string> }[] {
    return this.sources
      .filter((source) => source.credit === "primat")
      .map((source) => ({ source, branches: chosenBranches(this.store, source.chain), known: new Set(this.known(source.chain).map((b) => b.id)) }));
  }
}
