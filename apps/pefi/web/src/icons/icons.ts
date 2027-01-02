// The icons of websites on this device. The server gets them from the websites,
// so it takes an account. They are kept in the database of whoever is signed
// in, which shows them offline too and is deleted when they sign out. They
// aren't synced: every device asks for the ones it shows.
import type { Saved } from "../forecast/kept.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long an icon is shown before it's asked for again, as websites change theirs. */
const ICON_LIFE = 30 * DAY;
/** How long it counts that a website has none. It may only have been out of reach. */
const NONE_LIFE = DAY;
/** After a request failed, as when offline, nothing is asked for this long. */
const RETRY = MINUTE;
/** How many are asked for at once, so that a slow website doesn't hold up everything else. */
const AT_ONCE = 3;

interface Kept {
  /** When it was asked for. */
  read: number;
  /** A data: address, or null for none. */
  icon: string | null;
}

export class SiteIcons {
  private readonly ask: (host: string) => Promise<string | null>;
  private readonly now: () => number;
  private saved: Saved | undefined;
  private signedIn = false;
  private readonly known = new Map<string, Kept>();
  /** Looked up or asked for right now. */
  private readonly busy = new Set<string>();
  private asking = 0;
  private readonly waiting: (() => void)[] = [];
  private failedAt = -Infinity;
  private readonly listeners = new Set<() => void>();

  constructor(ask: (host: string) => Promise<string | null>, now: () => number = Date.now) {
    this.ask = ask;
    this.now = now;
  }

  /** Says whose device this is: where their icons are kept, and whether the server can be asked for more. */
  keepIn(saved: Saved, signedIn: boolean): void {
    this.saved = saved;
    this.signedIn = signedIn;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** The icon of a website, if it is here. */
  get(host: string): string | undefined {
    return this.known.get(host)?.icon ?? undefined;
  }

  /** Gets an icon, from the device or else from the server. Those who subscribed are told once it's here. */
  async want(host: string): Promise<void> {
    if (!host || this.busy.has(host) || this.isFresh(host)) return;
    this.busy.add(host);
    try {
      if (!this.known.has(host)) {
        const kept = await this.saved?.saved<Kept>(place(host)).catch(() => undefined);
        if (kept) this.know(host, kept);
      }
      if (this.signedIn && !this.isFresh(host)) await this.inTurn(() => this.fetch(host));
    } finally {
      this.busy.delete(host);
    }
  }

  private isFresh(host: string): boolean {
    const kept = this.known.get(host);
    return kept !== undefined && this.now() - kept.read < (kept.icon === null ? NONE_LIFE : ICON_LIFE);
  }

  private async fetch(host: string): Promise<void> {
    if (this.now() - this.failedAt < RETRY) return;
    let icon: string | null;
    try {
      icon = await this.ask(host);
    } catch {
      this.failedAt = this.now();
      return;
    }
    // One that was there stays if the website doesn't give it anymore.
    const kept: Kept = { read: this.now(), icon: icon ?? this.get(host) ?? null };
    this.know(host, kept);
    await this.saved?.save(place(host), kept).catch(() => {}); // it's asked for again the next time
  }

  private know(host: string, kept: Kept): void {
    this.known.set(host, kept);
    for (const listener of this.listeners) listener();
  }

  private async inTurn(work: () => Promise<void>): Promise<void> {
    if (this.asking >= AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    else this.asking++;
    try {
      await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.asking--;
    }
  }
}

const place = (host: string): string => `icon-${host}`;
