// Finished forecasts, kept on this device so that one is there at once the
// next time the app opens. They aren't synced: every device works out its
// own. They are in the database of whoever is signed in, which is deleted
// when they sign out.
//
// What is kept is bounded: so many forecasts, and so many bytes of numbers.
// The one that wasn't asked for the longest goes first. Each has a place of
// its own, and a list says what is in which place, so that nothing is left
// behind under a name that nobody knows anymore.
import type { ForecastSetup } from "../calc/plans/index.ts";
import type { TaxQuestion } from "../tax/answers.ts";
import type { Points } from "./job.ts";

/** A finished forecast as it is kept. */
export interface Finished {
  readonly setup: ForecastSetup;
  readonly points: Points;
  readonly missing: readonly TaxQuestion[];
  /** How long it took to work out on this device, in milliseconds. */
  readonly tookMs: number;
  /** When it was finished, in milliseconds since 1970. */
  readonly at: number;
}

/** Where they are kept: `saved` and `save` of the platform's Storage, which a test replaces. */
export interface Saved {
  saved<T>(name: string): Promise<T | undefined>;
  save(name: string, value: unknown): Promise<void>;
}

/** How many forecasts are kept at most. The comparison of the two ways of sampling alone has 16 small ones. */
export const PLACES = 40;
/** How many bytes of numbers at most, all together. One that is larger by itself isn't kept. */
export const BYTES = 8_000_000;

const LIST = "forecasts";
const place = (index: number): string => `forecast-${index}`;

interface Listed {
  key: string;
  /** When it was last asked for. */
  used: number;
  bytes: number;
}

/** The numbers of a forecast, which is nearly all of its size. */
export function bytesOf(finished: Finished): number {
  let numbers = finished.points.days.length;
  for (const line of [...finished.points.series, ...(finished.points.sum ? [finished.points.sum] : [])]) numbers += line.mean.length + line.quantiles.reduce((sum, q) => sum + q.length, 0);
  for (const series of finished.setup.series) numbers += series.history.reduce((sum, p) => sum + 3 + p.quantiles.length, 0);
  return numbers * 8;
}

export class Kept {
  private readonly saved: Saved;
  private readonly now: () => number;
  /** One change of the list at a time. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(saved: Saved, now: () => number = Date.now) {
    this.saved = saved;
    this.now = now;
  }

  /** The forecast with this key, if it is kept. */
  async read(key: string): Promise<Finished | undefined> {
    const list = await this.list();
    const index = list.findIndex((listed) => listed?.key === key);
    if (index < 0) return undefined;
    const kept = await this.saved.saved<{ key: string; finished: Finished }>(place(index));
    // Another tab may have put something else there since the list was read.
    if (kept?.key !== key) return undefined;
    void this.change((now) => {
      const listed = now[index];
      if (listed?.key === key) listed.used = this.now();
    });
    return kept.finished;
  }

  /** Keeps a forecast, in place of those that weren't asked for the longest if there is no room. */
  write(key: string, finished: Finished): Promise<void> {
    const bytes = bytesOf(finished);
    if (bytes > BYTES) return Promise.resolve();
    return this.change(async (list) => {
      let index = list.findIndex((listed) => listed?.key === key);
      if (index < 0) index = list.findIndex((listed) => listed === null);
      const oldest = () => list.reduce((best, listed, i) => (listed !== null && (best < 0 || listed.used < list[best]!.used) ? i : best), -1);
      if (index < 0) index = oldest();
      list[index] = null;
      const total = () => list.reduce((sum, listed) => sum + (listed?.bytes ?? 0), 0);
      while (total() + bytes > BYTES) {
        const out = oldest();
        list[out] = null;
        await this.saved.save(place(out), null);
      }
      await this.saved.save(place(index), { key, finished });
      list[index] = { key, used: this.now(), bytes };
    });
  }

  private async list(): Promise<(Listed | null)[]> {
    const list = (await this.saved.saved<(Listed | null)[]>(LIST)) ?? [];
    return Array.from({ length: PLACES }, (_, i) => list[i] ?? null);
  }

  /** Reads the list, changes it and writes it, after any change before it. */
  private change(work: (list: (Listed | null)[]) => void | Promise<void>): Promise<void> {
    const next = this.last.then(async () => {
      const list = await this.list();
      await work(list);
      await this.saved.save(LIST, list);
    });
    this.last = next.catch(() => {});
    return next;
  }
}
