// The Household that every screen works its numbers out from: a Book, the
// user's own today, the tax answers this device has and the Book's exchange
// rates (calc/README.md). One for a Book until one of those changes, so that
// what a Household has worked out is worked out once for all of them.
//
// Nothing here is a hook or reads the app's own tax tables, so that it runs
// in a test: useHousehold.ts has the hook, with the device's.
import { type Day, today } from "../calc/day.ts";
import { type Household, type PlainGiven, household, ratesOf } from "../calc/plans/index.ts";
import { type AnsweredTaxData, type TaxAnswers, type TaxQuestion, questionKey, taxDataFrom } from "../tax/answers.ts";
import type { Book } from "./book.ts";

/** What a calculation gave, or why it gave nothing. */
export type Answer<T> = { readonly value: T; readonly error?: undefined } | { readonly value?: undefined; readonly error: string };

/**
 * Works something out that may fail, as several of the plans do while the
 * forecast can't be loaded: `answer(() => budget(h))`. A screen shows the
 * error where the number would be. There is a value when `error` is undefined.
 */
export function answer<T>(work: () => T): Answer<T> {
  try {
    return { value: work() };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** The tax answers of the device, as much of `TaxTables` (tax/device.ts) as is read here. */
export interface TaxSource {
  /** Goes up whenever there are new answers. */
  readonly version: number;
  answers(): TaxAnswers;
  want(questions: readonly TaxQuestion[]): Promise<void>;
  subscribe(listener: () => void): () => void;
}

/** The clock and the page, which a test replaces. */
export interface Device {
  now(): Date;
  /** Does the work after so many milliseconds. Returns how to call that off. */
  after(ms: number, work: () => void): () => void;
  /** Tells when the page is shown again, as when the phone is unlocked. Returns how to stop that. */
  shown(listener: () => void): () => void;
}

const browser: Device = {
  now: () => new Date(),
  after: (ms, work) => {
    const timer = setTimeout(work, ms);
    return () => clearTimeout(timer);
  },
  shown: (listener) => {
    const check = () => {
      if (document.visibilityState === "visible") listener();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  },
};

/** How long a question that got no answer isn't asked again, as TaxTables waits after a failure. */
const ASK_AGAIN_MS = 60_000;

/** The milliseconds until the user's next day begins. */
export function untilMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

interface Made {
  readonly today: Day;
  readonly taxVersion: number;
  readonly household: Household;
}

/** What each Household here was made of, as plain data. */
const plain = new WeakMap<Household, { book: Book; given: PlainGiven }>();

/**
 * What a Household of `Households` was made of, as data that can be posted:
 * with a forecast's `params`, it is the job that `startForecast` takes in the
 * Web Worker, so that the worker works from exactly what the screen shows.
 */
export function plainOf(h: Household): { book: Book; given: PlainGiven } {
  const made = plain.get(h);
  if (!made) throw new Error("this Household wasn't made by useHousehold");
  return made;
}

export class Households {
  /** Goes up when the day or the tax answers changed, so that every Household is another one. */
  version = 0;
  private readonly tax: TaxSource;
  private readonly device: Device;
  private readonly made = new WeakMap<Book, Made>();
  private readonly listeners = new Set<() => void>();
  /** The questions passed on, by their key, with when. */
  private readonly asked = new Map<string, number>();
  private readonly asking = new Set<AnsweredTaxData>();
  private seen: { today: Day; taxVersion: number };
  private stop: (() => void) | undefined;

  constructor(tax: TaxSource, device: Device = browser) {
    this.tax = tax;
    this.device = device;
    this.seen = this.current();
  }

  /**
   * The Household of a Book today, with the tax answers the device has now.
   * The same one until the Book, the day or the answers are others. What its
   * calculations ask of Skatteverket's data and the device doesn't have is
   * fetched, and `version` goes up when it has come.
   */
  of(book: Book): Household {
    const { today, taxVersion } = this.current();
    let made = this.made.get(book);
    if (made?.today !== today || made.taxVersion !== taxVersion) {
      const answers = this.tax.answers();
      const rates = ratesOf(book);
      const h = household(book, { today, tax: this.asks(taxDataFrom(answers)), rates });
      plain.set(h, { book, given: { today, tax: answers, rates } });
      this.made.set(book, (made = { today, taxVersion, household: h }));
    }
    return made.household;
  }

  /**
   * Fetches what a calculation missed, such as a forecast's `missing` from
   * the Web Worker. A question that was passed on within the last minute
   * isn't passed on again, so asking for the same twice changes nothing, also
   * when every new Household misses it again. TaxTables keeps what it was
   * asked, and asks Skatteverket again by itself when the device is online.
   */
  want(questions: readonly TaxQuestion[]): void {
    const now = this.device.now().getTime();
    const fresh = questions.filter((question) => now - (this.asked.get(questionKey(question)) ?? -Infinity) >= ASK_AGAIN_MS);
    if (fresh.length === 0) return;
    for (const question of fresh) this.asked.set(questionKey(question), now);
    this.tax.want(fresh).catch((err) => console.error("tax tables", err));
  }

  /** Tells when `version` went up. While anyone listens, it follows the tax answers and the day. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.stop = this.follow();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0) return;
      this.stop?.();
      this.stop = undefined;
    };
  }

  private current(): { today: Day; taxVersion: number } {
    return { today: today(this.device.now()), taxVersion: this.tax.version };
  }

  /** Looks whether the day or the answers are others than the last time, and says so. */
  private check(): void {
    const now = this.current();
    if (now.today === this.seen.today && now.taxVersion === this.seen.taxVersion) return;
    this.seen = now;
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  private follow(): () => void {
    // It may have changed while nobody listened.
    this.check();
    const check = () => this.check();
    const unsubscribe = this.tax.subscribe(check);
    // The day changes at midnight on a device that stays open. A timer can be early, and stands still while the device sleeps: so it
    // looks at the clock, waits for the next midnight again, and the page looks once more when it is shown again.
    let cancel: () => void;
    const midnight = () => {
      cancel = this.device.after(untilMidnight(this.device.now()), () => {
        check();
        midnight();
      });
    };
    midnight();
    const hide = this.device.shown(() => {
      check();
      cancel();
      midnight();
    });
    return () => {
      unsubscribe();
      cancel();
      hide();
    };
  }

  /**
   * The tax data with what it lacks asked for. A calculation finds out what is
   * missing while it runs, wherever that is, so the question is passed on
   * right after it, and never in the middle of a render.
   */
  private asks(data: AnsweredTaxData): AnsweredTaxData {
    const later = () => {
      if (this.asking.has(data)) return;
      this.asking.add(data);
      queueMicrotask(() => {
        this.asking.delete(data);
        this.want(data.missing);
      });
    };
    const read =
      <A extends unknown[], R>(lookup: (...args: A) => R) =>
      (...args: A): R => {
        try {
          return lookup(...args);
        } catch (err) {
          later();
          throw err;
        }
      };
    return {
      get missing() {
        return data.missing;
      },
      tableNumber: read(data.tableNumber),
      table: read(data.table),
    };
  }
}
