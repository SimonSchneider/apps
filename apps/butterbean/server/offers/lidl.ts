// Reads lidl.se. Offers are the same in the whole country, on a handful of
// pages that the front page links to, for this week and the next.
import { decode } from "../../../../web/platform/html.ts";
import type { Offer } from "../../web/src/offers/offers.ts";
import type { Source } from "./service.ts";
import { dayOf, formatDeal, inSweden, known, parseCompare } from "./text.ts";

const SITE = "https://www.lidl.se";
export const LIDL_IMAGES = `${SITE}/assets/`;

export const lidl: Source = {
  chain: "lidl",
  branches: async () => [{ id: "se", name: "All of Lidl Sweden", place: "" }],
  async offers(client) {
    const pages = parseFront(await client.get(`${SITE}/`));
    if (pages.length === 0) throw new Error("the front page links to no offers");
    const out = new Map<string, Offer>();
    // Many are on several pages.
    for (const path of pages) for (const offer of parseOffers(await client.get(SITE + path))) if (!out.has(offer.id)) out.set(offer.id, offer);
    return [...out.values()];
  },
};

/** Pages without food, to save Lidl and ourselves the trouble. Whatever else is on the other pages is left out by its category. */
const OTHER = /^(verktyg|sport|mode|koek|hem-|badrum|baby|veckans-blommor|husdjur)/;

export function parseFront(page: string): string[] {
  const links = [...page.matchAll(/href="(\/c\/store\/([a-z0-9-]+)\/a\d+)"/g)];
  return [...new Set(links.filter(([, , name]) => !OTHER.test(name!)).map(([, path]) => path!))];
}

interface Price {
  price?: number;
  oldPrice?: number;
  basePrice?: { text?: string };
  packaging?: { text?: string };
  discount?: { discountText?: string };
}

interface Product {
  productId?: number;
  fullTitle?: string;
  image?: string;
  /** In seconds. */
  storeStartDate?: number;
  storeEndDate?: number;
  brand?: { name?: string; showBrand?: boolean };
  keyfacts?: { wonCategoryPrimary?: string };
  /** By region. All regions have had the same prices, under one key. */
  regionsPrices?: Record<string, { currentPrice?: Price; currentLidlPlusPrice?: { price?: Price; highlightText?: string } }>;
}

export function parseOffers(page: string): Offer[] {
  return [...page.matchAll(/data-grid-data="([^"]*)"/g)].flatMap(([, data]) => {
    const product = JSON.parse(decode(data!)) as Product;
    const category = product.keyfacts?.wonCategoryPrimary ?? "";
    if (!/\/(?:Mat och nära mat|Vin, öl och sprit)\//.test(category) || category.includes("/Blommor")) return [];
    return toOffer(product) ?? [];
  });
}

/** Returns nothing for products that are shown without a price. */
function toOffer(p: Product): Offer | undefined {
  const prices = p.regionsPrices?.["1"];
  if (!prices || !p.fullTitle || !p.storeStartDate || !p.storeEndDate) return undefined;
  const plus = prices.currentLidlPlusPrice;
  const member = !!plus?.price?.price;
  const price = member ? plus.price! : prices.currentPrice;
  if (!price?.price || price.price < 0) return undefined;
  const how = (member ? plus.highlightText : price.discount?.discountText) ?? "";

  const brand = p.brand?.showBrand ? p.brand.name : undefined;
  const title = p.fullTitle.trim();
  const [from, to] = [p.storeStartDate, p.storeEndDate].map((seconds) => dayOf(inSweden(seconds * 1000)));
  const count = Number(/^(\d+) för:?$/.exec(how)?.[1] ?? 1);
  const base = price.basePrice?.text ?? "";
  const packaging = price.packaging?.text ?? "";
  // Sold by weight or piece: "/kg (Ca 500 g)"
  const loose = /^\/(kg|st)\b\s*(?:\(([^)]*)\))?/;
  const [inBase, inPackaging] = [loose.exec(base), loose.exec(packaging)];
  const unit = (inBase ?? inPackaging)?.[1] ?? "st";
  const size = inBase || !inPackaging ? packaging.replace(/\/förp\.$/, "") || inBase?.[2] : inPackaging[2];
  return known({
    id: `${p.productId}-${from}`,
    name: brand && title.startsWith(brand) ? title.slice(brand.length).trim() : title,
    brand,
    size,
    deal: formatDeal(price.price, count, unit),
    price: price.price,
    count,
    unit,
    ...(unit === "kg" ? { compare: price.price / count, comparePer: "kg" } : inBase || inPackaging ? {} : parseCompare(base)),
    regular: count === 1 && (price.oldPrice ?? 0) > price.price ? price.oldPrice : undefined, // of several it's the sum
    member,
    limit: how.startsWith("Kupong") ? "Kupong i Lidl Plus" : undefined,
    image: p.image?.startsWith(LIDL_IMAGES) ? p.image : undefined,
    from,
    to,
  });
}
