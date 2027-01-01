// Reads coop.se. Offers differ per store. A store's page says which number it
// has in Coop's offer service, and how the page itself asks that service for
// the store's offers.
import type { Branch, Offer } from "../../web/src/offers/offers.ts";
import type { Source } from "./service.ts";
import { formatDeal, known, parseCompare } from "./text.ts";

const STORES = "https://www.coop.se/butiker-erbjudanden/";
export const COOP_IMAGES = "https://res.cloudinary.com/coopsverige/image/upload/";

export const coop: Source = {
  chain: "coop",
  // From the site map. A branch's id is the end of its address, such as "stora-coop/stora-coop-boden".
  branches: async (client) => parseBranches(await client.get("https://www.coop.se/sitemap_pages.xml")),
  // The store's page, and the request that the page makes.
  async offers(client, branch) {
    const { address, key } = parseStore(await client.get(`${STORES}${branch}/`));
    return parseOffers(await client.get(address, { "Ocp-Apim-Subscription-Key": key }));
  },
};

export function parseBranches(page: string): Branch[] {
  if (!page.includes("<urlset")) throw new Error("that isn't a site map");
  return [...page.matchAll(/<loc>([^<]*)<\/loc>/g)].flatMap(([, address]) => {
    const m = address!.trim().startsWith(STORES) && /^([^/?#%]+\/([^/?#%]+))\/?$/.exec(address!.trim().slice(STORES.length));
    return m && m[1]!.length <= 50 ? [{ id: m[1]!, name: nameFromSlug(m[2]!), place: "" }] : [];
  });
}

/** Makes "Stora Coop Harnosand" of "stora-coop-harnosand". The site map has no better names. */
const nameFromSlug = (slug: string): string => slug.split("-").map((w) => w.slice(0, 1).toUpperCase() + w.slice(1)).join(" ");

/** Finds what the page uses to load its offers. The key is the same for every visitor and is part of the page. */
export function parseStore(page: string): { address: string; key: string } {
  const number = /"ledgerAccountNumber":"?(\d+)/.exec(page)?.[1];
  const service = /"dkeUrl":"(https:\/\/external\.api\.coop\.se\/[^"?#]+)"/.exec(page)?.[1];
  const key = /"dkeKey":"([^"]+)"/.exec(page)?.[1];
  if (!number || !service || !key) throw new Error("the store's page doesn't say where its offers are");
  // The page gives the number without its leading zeros.
  return { address: `${service}sorting-groups/${number.padStart(6, "0")}?api-version=v3&clustered=true&grouped=true`, key };
}

/** Asks for a small version, as the originals can be several MB. */
export function smallImage(address = ""): string | undefined {
  const url = address.startsWith("//") ? `https:${address}` : address;
  const file = url.startsWith(COOP_IMAGES) && url.slice(COOP_IMAGES.length);
  return file ? `${COOP_IMAGES}c_fit,w_200,h_200,f_auto,q_auto/${file}` : undefined;
}

interface Answer {
  sortingGroups?: {
    offers?: {
      id?: string;
      campaignStartDate?: string;
      campaignEndDate?: string;
      priceInformation?: { discountValue?: number; isMemberPrice?: boolean; unit?: string; termStyle?: string; quantity?: number };
      content?: { title?: string; brand?: string; imageUrl?: string; amountInformation?: string; comparativePriceText?: string; dealOfferLimitText?: string };
    }[];
  }[];
}

export function parseOffers(data: string): Offer[] {
  const out = new Map<string, Offer | undefined>();
  const odd: string[] = [];
  // The first group has all of them, and the others are parts of it.
  for (const o of ((JSON.parse(data) as Answer).sortingGroups ?? []).flatMap((g) => g.offers ?? [])) {
    const { id = "", priceInformation: p = {}, content: text = {} } = o;
    const { discountValue: price = 0, quantity: count = 0, termStyle } = p;
    if (out.has(id) || termStyle === "Regular Price") continue;
    out.set(id, undefined);
    const percentage = termStyle === "Percentage Off";
    if (!id || !text.title || !(price > 0) || !(count >= 1) || (!percentage && termStyle !== "Discount Price")) {
      odd.push(`${id}: ${JSON.stringify(p)}`);
      continue;
    }
    const unit = p.unit === "kg" ? "kg" : "st"; // sometimes it's an internal code
    const compared = parseCompare(text.comparativePriceText);
    const withoutDot = (s = "") => s.trim().replace(/\.$/, "");
    out.set(id, known({
      id,
      name: text.title.trim(),
      brand: text.brand?.replace(/^[ .]+|[ .]+$/g, ""),
      size: withoutDot(text.amountInformation),
      ...(percentage ? { deal: `${price} % rabatt` } : { deal: formatDeal(price, count, unit), price, count, unit }),
      ...(!percentage && !compared.compare && unit === "kg" ? { compare: price / count, comparePer: "kg" } : compared),
      member: p.isMemberPrice,
      limit: withoutDot(text.dealOfferLimitText),
      image: smallImage(text.imageUrl),
      // Local times, such as 2026-12-27T23:59:59.
      from: o.campaignStartDate?.split("T")[0],
      to: o.campaignEndDate?.split("T")[0],
    }));
  }
  const offers = [...out.values()].filter((o) => o !== undefined);
  if (odd.length * 4 > offers.length) throw new Error(`${odd.length} of ${offers.length + odd.length} offers aren't as expected, such as ${odd[0]}`);
  return offers;
}
