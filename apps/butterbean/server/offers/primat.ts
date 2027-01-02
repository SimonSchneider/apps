// Primat collects the prices of Swedish chains. We use it for chains whose own
// websites don't want automated visits, and for ordinary prices. Its terms ask
// for a visible credit where its prices show on the free plan, which we have
// only under Account, and forbid passing the data on as a data set. See https://primat.nu/api and https://primat.nu/villkor.
import type { Branch, Offer } from "../../web/src/offers/offers.ts";
import type { Product } from "../../web/src/offers/regular.ts";
import type { Client } from "./client.ts";
import type { Source } from "./service.ts";
import { dayOf, formatDeal, fromSweden, inSweden, known, toOre } from "./text.ts";

const API = "https://primat.nu/api/v3";

// The free plan allows 2,000 rows a day and 200 at a time, or 100 until the key
// is confirmed. A store has up to 1,500 offers.
export const PAGE = 100;
const PAGES = 20;
/** How many products a search for prices gets. */
export const PRODUCTS = 10;

// Primat has nearly all of a day's offers by COMPLETE. On Mondays, when most of
// them change, we look from early on, as last week's are over by then.
const EARLY = 6;
const COMPLETE = 11;

interface Row {
  product_id?: string;
  name?: string;
  brand?: string | null;
  amount?: number | null;
  unit?: string | null;
  /** Then prices are for about the amount. */
  sold_by_weight?: boolean;
  /** "Mejeri, ost & ägg > Smör" */
  category?: string | null;
  member_price?: number | null;
  /** For each of them. */
  multi_price?: number | null;
  multi_count?: number | null;
  member_multi_price?: number | null;
  member_multi_count?: number | null;
  offer_price?: number | null;
  offer_normal_price?: number | null;
  offer_label?: string | null;
  offer_valid_until?: string | null;
}

interface Found {
  name?: string;
  amount?: number | null;
  unit?: string | null;
  sold_by_weight?: boolean;
  prices?: { regular?: number | null; comparison?: { price?: number; unit?: string } | null; offer?: { normal_price?: number | null } | null };
}

export class Primat {
  private readonly key: string;

  constructor(key: string) {
    this.key = key;
  }

  private async get<T>(client: Client, path: string, query: Record<string, string> = {}): Promise<T> {
    const body = await client.get(`${API}${path}?${new URLSearchParams(Object.entries(query).sort(([a], [b]) => (a < b ? -1 : 1)))}`, { Authorization: `Bearer ${this.key}` });
    return JSON.parse(body) as T;
  }

  /** The chains that we read through Primat. */
  chains(): Source[] {
    return ["hemkop", "ica"].map((chain) => ({
      chain,
      through: "primat",
      due,
      isReady: (client, branch) => this.isReady(client, chain, branch),
      branches: (client) => this.branches(client, chain),
      offers: (client, branch) => this.offers(client, chain, branch),
    }));
  }

  private async branches(client: Client, chain: string): Promise<Branch[]> {
    const { data } = await this.get<{ data: { chain?: string; store_id?: string; name?: string; city?: string | null; available?: boolean }[] }>(client, "/stores");
    return data.flatMap((s) => (s.chain === chain && s.available && s.store_id && s.store_id.length <= 50 && s.name ? [{ id: s.store_id, name: s.name, place: s.city ?? "" }] : []));
  }

  /** Whether Primat has the day's offers of a store. While it still has the day before's, it says so in a note. Asking takes one row. */
  private async isReady(client: Client, chain: string, branch: string): Promise<boolean> {
    if (inSweden(client.time.now()).getUTCHours() >= COMPLETE) return true; // the note can be about something else
    const { note } = await this.get<{ note?: string }>(client, "/prices", { stores: `${chain}:${branch}`, offers: "1", limit: "1" });
    return !note;
  }

  private async offers(client: Client, chain: string, branch: string): Promise<Offer[]> {
    const out: Offer[] = [];
    let [rows, odd] = [0, 0];
    let cursor: string | null | undefined;
    for (let page = 0; page < PAGES; page++) {
      const got = await this.get<{ data: Row[]; next_cursor?: string | null }>(client, "/prices", { stores: `${chain}:${branch}`, offers: "1", limit: `${PAGE}`, ...(cursor && { cursor }) });
      for (const row of got.data) {
        rows++;
        if (/online/i.test(row.offer_label ?? "")) continue;
        const offer = toOffer(row);
        if (offer) out.push(offer);
        else odd++;
      }
      cursor = got.next_cursor;
      if (cursor) continue;
      if (odd * 4 > rows) throw new Error(`primat: ${odd} of ${rows} offers are odd`);
      return out;
    }
    throw new Error("primat: more offers than expected");
  }

  /** How many rows the key may still read today. Asking is free. */
  async rowsLeft(client: Client): Promise<number> {
    const { plan } = await this.get<{ plan?: { rows_left_today?: number | null } }>(client, "/me");
    return plan?.rows_left_today ?? Infinity; // a plan without a daily limit
  }

  /**
   * Finds what is sold under a name, with ordinary prices. Without stores, such
   * as "hemkop:4256", each chain answers for its cheapest store in the country.
   */
  async products(client: Client, name: string, stores: string[]): Promise<Product[]> {
    const { data } = await this.get<{ data: Found[] }>(client, "/products", { q: name, limit: `${PRODUCTS}`, ...(stores.length > 0 && { stores: stores.join(",") }) });
    let unsure = false;
    const out = data.flatMap((r): Product[] => {
      const { price: compare = 0, unit: comparePer = "" } = r.prices?.comparison ?? {};
      const now = r.prices?.regular ?? 0;
      if (!r.name || !(compare > 0) || !["kg", "l", "st"].includes(comparePer)) return [];
      // During a campaign, "regular" and the comparison can be the campaign's
      // price. That mustn't be kept as the ordinary one.
      const normal = r.prices?.offer ? (r.prices.offer.normal_price ?? 0) : now;
      if (r.prices?.offer && (normal <= 0 || now <= 0)) {
        unsure = true;
        return [];
      }
      const pack = Math.max(normal, now);
      const left = drained(r.name, r.amount, r.unit);
      const size = inUnits(r.amount, r.unit);
      const ordinary = now > 0 ? (compare * pack) / now : compare;
      return [{
        name: r.name,
        compare: toOre(ordinary * left),
        comparePer,
        ...(pack > 0 && !r.sold_by_weight && (size?.per === "kg" || size?.per === "l") && { pack: toOre(pack), packSize: Math.round((size.amount / left) * 1000) }),
      }];
    });
    if (out.length === 0 && unsure) throw new Error("primat: only campaign prices right now");
    return out;
  }
}

/**
 * When to read a store's offers again. They mostly change on Mondays, and may
 * still be incomplete early that day, so they're read once more then. Reading
 * them daily would use up the free plan.
 */
export function due(read: number): number {
  const local = inSweden(read);
  for (let day = 0; ; day++) {
    for (const hour of [EARLY, COMPLETE]) {
      const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day, hour);
      const weekday = new Date(wall).getUTCDay();
      const at = fromSweden(wall);
      if ((weekday === 1 || (weekday === 4 && hour === COMPLETE)) && at > read) return at;
    }
  }
}

export function toOffer(r: Row): Offer | undefined {
  // The campaign's price for each. The others say what it takes.
  let each = r.offer_price ?? 0;
  if (!r.product_id || !r.name || each <= 0) return undefined;
  const is = (price: number | null | undefined) => !!price && Math.abs(price - each) < 0.01;
  let [count, member] = [1, false];
  if (is(r.member_price)) member = true;
  else if ((r.multi_count ?? 0) > 1 && is(r.multi_price)) count = r.multi_count!;
  else if ((r.member_multi_count ?? 0) > 1 && is(r.member_multi_price)) [count, member] = [r.member_multi_count!, true];

  const size = inUnits(r.amount, r.unit);
  const compare = size && toOre(each / size.amount);
  let normal = r.offer_normal_price ?? 0;
  const byWeight = !!r.sold_by_weight && count === 1 && size?.per === "kg";
  if (byWeight) [normal, each] = [toOre(normal / size.amount), compare!];
  const price = toOre(each * count);
  const unit = byWeight ? "kg" : "st";
  return known({
    id: r.product_id,
    name: r.name,
    brand: r.brand ?? undefined,
    size: !byWeight && r.amount && r.amount > 0 && r.unit ? `${String(r.amount).replace(".", ",")} ${r.unit}` : undefined,
    deal: formatDeal(price, count, unit),
    price,
    count,
    unit,
    compare,
    comparePer: size?.per,
    regular: normal > each ? normal : undefined,
    member,
    limit: /\bmax\s+\d+[^,.;]*/i.exec(r.offer_label ?? "")?.[0],
    category: r.category?.split(" > ")[0],
    to: r.offer_valid_until ? dayOf(inSweden(Date.parse(r.offer_valid_until))) : undefined,
  });
}

/**
 * How much of the size in a product's name is left without the liquid, or 1.
 * "Ansjovis 125g" is priced by its 79 g of fish, but recipes go by what it says
 * on the tin.
 */
export function drained(name: string, amount: number | null | undefined, unit: string | null | undefined): number {
  const m = /(\d+(?:[.,]\d+)?)\s*(kg|hg|g|l|dl|cl|ml)(?:[^\p{L}]|$)/iu.exec(name);
  const onTin = m && inUnits(Number(m[1]!.replace(",", ".")), m[2]);
  const inTin = inUnits(amount, unit);
  if (!onTin || !inTin || onTin.per !== inTin.per) return 1;
  const left = inTin.amount / onTin.amount;
  return left >= 1 || left < 0.4 ? 1 : left;
}

/** How many of each are in what we compare by. */
const UNITS: Record<string, [many: number, per: string]> = { g: [1000, "kg"], hg: [10, "kg"], kg: [1, "kg"], ml: [1000, "l"], cl: [100, "l"], dl: [10, "l"], l: [1, "l"], st: [1, "st"] };

/** Converts an amount to kg, l or st. */
function inUnits(amount: number | null | undefined, unit: string | null | undefined): { amount: number; per: string } | undefined {
  const known = UNITS[unit?.toLowerCase() ?? ""];
  return known && amount && amount > 0 ? { amount: amount / known[0], per: known[1] } : undefined;
}
