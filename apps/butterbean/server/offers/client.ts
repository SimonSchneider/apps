// Fetches pages the way websites ask for: it obeys robots.txt, including its
// delays and visiting hours, and makes one request at a time.
import { readBytes } from "../../../../server/http.ts";
import { DAY, MINUTE } from "../../../../server/store.ts";
import { Robots } from "./robots.ts";

/** What a robots.txt would call us. */
const ROBOTS_NAME = "mealplanner";
const USER_AGENT = "Mozilla/5.0 (compatible; MealPlanner; reads weekly offers once a day)";

const MIN_DELAY = 3000;
const MAX_DELAY = MINUTE;
const MAX_BODY = 20 << 20;
const TIMEOUT = MINUTE / 2;

/** A website doesn't want us there. Nothing here tries to get around that. */
export class Refused extends Error {}
/** It's better to come back at another time of day, as robots.txt asks for, or when there are new offers. */
export class Closed extends Error {}

/** Tests have another one. */
export interface Time {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const real: Time = { now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };

interface Host {
  /** When the last request ended. */
  last?: number;
  rules: Robots;
  rulesRead?: number;
}

export type Fetch = (address: string, init: RequestInit) => Promise<Response>;

export class Client {
  readonly time: Time;
  private readonly fetch: Fetch;
  private readonly hosts = new Map<string, Host>();
  private busy: Promise<unknown> = Promise.resolve();

  constructor(fetch: Fetch = (address, init) => globalThis.fetch(address, init), time = real) {
    this.fetch = fetch;
    this.time = time;
  }

  get(address: string, headers: Record<string, string> = {}): Promise<string> {
    const page = this.busy.then(() => this.visit(new URL(address), headers));
    this.busy = page.catch(() => {});
    return page;
  }

  private async visit(url: URL, headers: Record<string, string>): Promise<string> {
    let host = this.hosts.get(url.host);
    if (!host) this.hosts.set(url.host, (host = { rules: new Robots("", ROBOTS_NAME) }));
    if (host.rulesRead === undefined || this.time.now() - host.rulesRead > DAY) await this.readRobots(host, url);
    if (!host.rules.allows(url.pathname + url.search)) throw new Refused(`robots.txt disallows ${url.pathname}`);
    await this.wait(host);
    if (!host.rules.isOpen(this.time.now())) throw new Closed(`${url.host} asks for visits at another time`);
    const { status, body } = await this.request(host, url, headers);
    if ([401, 403, 429].includes(status)) throw new Refused(`${url.host} answers ${status}`);
    if (status !== 200) throw new Error(`${url.host}${url.pathname} answers ${status}`);
    return body;
  }

  private async readRobots(host: Host, url: URL): Promise<void> {
    await this.wait(host);
    const { status, body } = await this.request(host, new URL("/robots.txt", url), {});
    if (status !== 200 && status !== 404 && status !== 410) throw new Refused(`the robots.txt of ${url.host} answers ${status}`);
    host.rules = new Robots(status === 200 ? body : "", ROBOTS_NAME);
    host.rulesRead = this.time.now();
  }

  private async wait({ last, rules }: Host): Promise<void> {
    if (last === undefined) return;
    const ms = last + Math.min(Math.max(rules.delay, MIN_DELAY), MAX_DELAY) - this.time.now();
    if (ms > 0) await this.time.sleep(ms);
  }

  private async request(host: Host, url: URL, headers: Record<string, string>): Promise<{ status: number; body: string }> {
    const signal = AbortSignal.timeout(TIMEOUT);
    try {
      for (let redirects = 0, to = url; ; redirects++) {
        const res = await this.fetch(to.href, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "sv", ...headers }, redirect: "manual", signal });
        const location = res.status >= 300 && res.status < 400 && res.headers.get("Location");
        if (!location) {
          const { data, more } = await readBytes(res, MAX_BODY);
          if (more) throw new Error(`${to.host}${to.pathname} is too large`);
          return { status: res.status, body: new TextDecoder().decode(data) };
        }
        await res.body?.cancel();
        // The rules were checked for the first address. Another host has rules of its own.
        const next = new URL(location, to);
        if (redirects === 3 || next.origin !== url.origin) throw new Error(`unexpected redirect to ${next.origin}${next.pathname}`);
        to = next;
      }
    } finally {
      host.last = this.time.now();
    }
  }
}
