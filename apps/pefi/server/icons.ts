// The icon of a website, to show next to what is paid there. This server asks
// the website itself, and only for its first page: no service that collects
// icons learns which ones somebody has bills from, and the website learns
// nothing of whose device it is or of the rest of the link.
import { readBytes } from "../../../server/http.ts";
import { markup } from "../../../server/markup.ts";
import { follow, isWebAddress, type FetchPublic } from "../../../server/outside.ts";
import { pictureType } from "../../../server/uploads.ts";

/** For everything that is asked for one icon. */
const TIMEOUT = 15_000;
/** Icons are named near the top of a page, so one that is cut off is still useful. */
const MAX_PAGE = 1 << 20;
const MAX_ICON = 100 << 10;
/** In pixels. What is shown is smaller, on a screen with up to three pixels for one. */
const GOOD_SIZE = 96;
/** How many of the icons that a page names are tried. */
const TRIED = 4;

/** Whether this is the name of a public website: "www.example.com", but no address of a computer. */
export const isSite = (host: string): boolean => host.length <= 253 && /^([a-z0-9_-]+\.)+[a-z][a-z0-9-]*$/.test(host) && URL.parse(`https://${host}/`)?.hostname === host;

/** The icon of the website with this name as a data: address, or null if it has none that can be read. */
export async function findIcon(fetchPublic: FetchPublic, host: string): Promise<string | null> {
  const signal = AbortSignal.timeout(TIMEOUT);
  // A part for customers, such as minasidor.example.se, may have no icon or only lead to signing in elsewhere.
  const parent = host.split(".").length > 2 ? host.slice(host.indexOf(".") + 1) : undefined;
  return (await iconAt(fetchPublic, host, signal, parent)) ?? (parent === undefined ? null : await iconAt(fetchPublic, parent, signal));
}

/** @param within if given, a page that isn't in this domain doesn't count */
async function iconAt(fetchPublic: FetchPublic, host: string, signal: AbortSignal, within?: string): Promise<string | null> {
  const home = new URL(`https://${host}/`);
  const page = await get(fetchPublic, home, "text/html,application/xhtml+xml", MAX_PAGE, signal);
  const counts = page && (within === undefined || page.url.hostname === within || page.url.hostname.endsWith(`.${within}`));
  const named = counts ? iconsOf(new TextDecoder().decode(page.data), page.url).slice(0, TRIED) : [];
  // Where browsers and phones look when a page names none.
  const usual = ["/apple-touch-icon.png", "/favicon.ico"].map((path) => new URL(path, home));
  const tried = new Set<string>();
  for (const url of [...named, ...usual]) {
    if (tried.has(url.href)) continue;
    tried.add(url.href);
    const got = await get(fetchPublic, url, "image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5", MAX_ICON, signal);
    const type = got && !got.more && iconType(got.data);
    if (type) return `data:${type};base64,${Buffer.from(got.data).toString("base64")}`;
  }
  return null;
}

async function get(fetchPublic: FetchPublic, address: URL, accept: string, max: number, signal: AbortSignal): Promise<{ data: Uint8Array; more: boolean; url: URL } | undefined> {
  try {
    const headers = { "User-Agent": "Mozilla/5.0 (compatible; Pefi icons)", Accept: accept, "Accept-Language": "sv, en;q=0.8, *;q=0.5" };
    const { res, url } = await follow(fetchPublic, address, headers, signal);
    if (res.status === 200) return { ...(await readBytes(res, max)), url };
    await res.body?.cancel();
  } catch {
    // Without an icon, its first letter shows. Which websites were asked isn't for the log.
  }
  return undefined;
}

/** The addresses of the icons that a page names, the most fitting first. */
export function iconsOf(page: string, address: URL): URL[] {
  const found: { url: URL; size: number }[] = [];
  let base = address;
  for (const part of markup(page)) {
    if (!("name" in part) || part.closing) continue;
    if (part.name === "body") break;
    const of = (name: string) => part.attributes.get(name)?.trim() ?? "";
    if (part.name === "base" && of("href")) base = URL.parse(of("href"), address) ?? base;
    if (part.name !== "link") continue;
    const rel = of("rel").toLowerCase().split(/\s+/);
    const touch = rel.some((word) => word.startsWith("apple-touch-icon"));
    // Icons show on white here, so one that is made for a dark background wouldn't be seen.
    if ((!touch && !rel.includes("icon")) || /scheme:\s*dark/i.test(of("media"))) continue;
    const url = of("href") ? URL.parse(of("href"), base) : null;
    if (!url || !isWebAddress(url)) continue;
    const drawn = of("type") === "image/svg+xml" || url.pathname.endsWith(".svg");
    const sizes = [...of("sizes").matchAll(/(\d+)x\d+/gi)].map((size) => Number(size[1]));
    found.push({ url, size: drawn ? GOOD_SIZE : sizes.length > 0 ? Math.max(...sizes) : touch ? 180 : 32 });
  }
  // The smallest of those that are large enough, and then the largest of the others.
  const rank = ({ size }: { size: number }) => (size >= GOOD_SIZE ? size - GOOD_SIZE : 1e6 - size);
  return found.sort((a, b) => rank(a) - rank(b)).map(({ url }) => url);
}

/**
 * The type of an icon by what is in it. Unlike a photo it may be an SVG: it is
 * only ever shown as a picture, where no script in it runs and nothing is loaded.
 */
function iconType(data: Uint8Array): string | undefined {
  if (data.length > 4 && data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0) return "image/x-icon";
  const start = new TextDecoder().decode(data.subarray(0, 2000)).trimStart();
  if (/^<(\?xml|!--|!doctype svg|svg)/i.test(start) && /<svg[\s>]/i.test(start)) return "image/svg+xml";
  return pictureType(data);
}
