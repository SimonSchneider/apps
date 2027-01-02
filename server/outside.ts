// Requests to addresses that people give. The server often runs inside a home
// network, so these only ever go to public web servers.

/** Makes one GET request, without following redirects. It fails for anything that isn't on the public internet. */
export type FetchPublic = (url: URL, headers: Record<string, string>, signal: AbortSignal) => Promise<Response>;

// Ranges that aren't on the public internet, or that lead into other ranges.
const SPECIAL_4 = [
  "0.0.0.0/8", // this network
  "10.0.0.0/8",
  "100.64.0.0/10", // carrier-grade NAT, also used by Tailscale
  "127.0.0.0/8",
  "169.254.0.0/16", // link-local, also where clouds have their metadata
  "172.16.0.0/12",
  "192.0.0.0/24", // protocol assignments
  "192.0.2.0/24", // documentation
  "192.88.99.0/24", // 6to4 relays
  "192.168.0.0/16",
  "198.18.0.0/15", // benchmarks
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/3", // multicast, reserved, and broadcast
];
/** All public IPv6 addresses are in here. NAT64, unique local and link-local addresses aren't. */
const PUBLIC_6 = "2000::/3";
const SPECIAL_6 = [
  "2001::/23", // protocol assignments, such as Teredo
  "2001:db8::/32", // documentation
  "2002::/16", // 6to4, which holds an IPv4 address
  "3fff::/20", // documentation
];

/** The address as a number, however it's written, or undefined if it isn't one. */
function toNumber(address: string): { bits: 32 | 128; value: bigint } | undefined {
  const join = (parts: number[], size: number) => parts.reduce((sum, part) => (sum << BigInt(size)) | BigInt(part), 0n);
  if (!address.includes(":")) {
    const host = URL.parse(`http://${address}/`)?.hostname ?? "";
    return /^\d+\.\d+\.\d+\.\d+$/.test(host) ? { bits: 32, value: join(host.split(".").map(Number), 8) } : undefined;
  }
  // URLs have only one way of writing an IPv6 address, and no zones.
  const host = URL.parse(`http://[${address.replace(/^\[|\]$/g, "").replace(/%.*$/, "")}]/`)?.hostname.slice(1, -1);
  if (!host) return undefined;
  const [start, end] = host.split("::").map((half) => half.split(":").filter(Boolean).map((part) => parseInt(part, 16)));
  const parts = end ? [...start!, ...Array<number>(8 - start!.length - end.length).fill(0), ...end] : start!;
  const value = join(parts, 16);
  // One that stands for an IPv4 address.
  return value >> 32n === 0xffffn ? { bits: 32, value: value & 0xffffffffn } : { bits: 128, value };
}

function isIn(ip: { bits: number; value: bigint }, range: string): boolean {
  const [start, length] = range.split("/") as [string, string];
  const shift = BigInt(ip.bits - Number(length));
  return ip.value >> shift === toNumber(start)!.value >> shift;
}

/** Whether an IP address is on the public internet. */
export function isPublic(address: string): boolean {
  const ip = toNumber(address);
  if (!ip) return false;
  if (ip.bits === 32) return !SPECIAL_4.some((range) => isIn(ip, range));
  return isIn(ip, PUBLIC_6) && !SPECIAL_6.some((range) => isIn(ip, range));
}

/** The port that an address leads to. It throws for all but those of ordinary web servers. */
export function portOf(url: URL): number {
  const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80);
  if (!/^https?:$/.test(url.protocol) || (port !== 80 && port !== 443)) throw new Error(`${url.origin} isn't a public web server`);
  return port;
}

/**
 * For Cloudflare, where nothing private can be reached, and for workerd on
 * another computer, which by itself only connects to public addresses.
 */
export const fetchFromWorker: FetchPublic = async (url, headers, signal) => {
  portOf(url);
  const literal = toNumber(url.hostname);
  if (url.hostname === "localhost" || (literal && !isPublic(url.hostname))) throw new Error(`${url.hostname} isn't public`);
  return fetch(url, { headers, signal, redirect: "manual" });
};

/** Whether an address is one of the web, without a name and a password in it. */
export const isWebAddress = (url: URL): boolean => /^https?:$/.test(url.protocol) && !!url.hostname && !url.username && !url.password;

const MAX_REDIRECTS = 5;

/** Makes a request, and goes where it's sent on to. It fails if that's nowhere, and else gives the last answer and its address. */
export async function follow(fetchPublic: FetchPublic, url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<{ res: Response; url: URL }> {
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const res = await fetchPublic(url, headers, signal);
    if (![301, 302, 303, 307, 308].includes(res.status)) return { res, url };
    await res.body?.cancel();
    const next = URL.parse(res.headers.get("Location") ?? "", url);
    if (!next || !isWebAddress(next)) throw new Error(`${url.host} leads nowhere`);
    url = next;
  }
  throw new Error(`${url.host} leads on and on`);
}
