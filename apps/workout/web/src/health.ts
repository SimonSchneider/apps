// Saving workouts to Apple Health, which only the app for iPhone can: ios/ has
// it, and shows this web app inside. The web app says which workouts are
// finished and which were deleted, and that app compares it with what it has
// saved. So a workout that was added on another device, moved or deleted is put
// right the next time, and so is one that Health didn't take.
import type { Ask } from "platform/native.ts";
import type { Store } from "platform/sync/store.ts";
import type { Log } from "./log/log.ts";

/** A finished workout, as the app for iPhone takes it. Times are Unix milliseconds. */
export interface HealthWorkout {
  id: string;
  start: number;
  end: number;
}

export interface ForHealth {
  workouts: HealthWorkout[];
  /** The ids of workouts that were deleted, whenever they ended. */
  removed: string[];
}

/** The workouts that ended at a time or later, oldest first, and all that were deleted. */
export function forHealth(log: Log, since: number): ForHealth {
  const workouts = log
    .all("session")
    .flatMap(({ id, startedAt: start, endedAt: end }) => (end !== null && end >= since && end > start ? [{ id, start, end }] : []))
    .sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
  const removed = log
    .export()
    .filter((r) => r.type === "session" && r.deleted)
    .map((r) => r.id)
    .sort();
  return { workouts, removed };
}

type Keeper = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

const kept = (owner: string): string => `health:${owner}`;

/** Forgets that someone's workouts were saved to Apple Health from this device, once they sign out. Those in Health stay. */
export const forgetHealth = (owner: string): void => localStorage.removeItem(kept(owner));

/** How long the log has to be left alone before the app is told. A workout that's imported is many changes. */
const WAIT = 1000;

/** Whether this device saves workouts to Apple Health, and telling the app for iPhone about them. */
export class Health {
  /** How many workouts the app has in Apple Health, and how many it couldn't save last time. Undefined until it answered. */
  result: { there: number; failed: number } | undefined;
  version = 0;
  private readonly ask: Ask;
  private readonly log: Log;
  private readonly owner: string;
  private readonly keeper: Keeper;
  private readonly listeners = new Set<() => void>();
  /** What the app was told last, if it took all of it. */
  private told = "";
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(ask: Ask, log: Log, owner: string, keeper: Keeper = localStorage) {
    this.ask = ask;
    this.log = log;
    this.owner = owner;
    this.keeper = keeper;
  }

  subscribe(f: () => void): () => void {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  }

  private changed(): void {
    this.version++;
    for (const f of [...this.listeners]) f();
  }

  /** Workouts that ended at this time or later are saved. Undefined if none are. */
  get since(): number | undefined {
    const text = this.keeper.getItem(kept(this.owner));
    const since = text === null ? NaN : Number(text);
    return Number.isFinite(since) ? since : undefined;
  }

  /** Asks the person to allow it, which iOS does only the first time. Returns whether workouts are saved from now on. */
  async turnOn(): Promise<boolean> {
    const answer = (await this.ask({ ask: "allow" }).catch(() => undefined)) as { allowed?: unknown } | undefined;
    if (answer?.allowed !== true) return false;
    this.keep(Date.now());
    return true;
  }

  /** Saves the workouts from before it was turned on as well. */
  withEarlier(): void {
    this.keep(0);
  }

  /** What's in Apple Health stays there. */
  turnOff(): void {
    this.keeper.removeItem(kept(this.owner));
    this.told = "";
    this.result = undefined;
    this.changed();
  }

  private keep(since: number): void {
    this.keeper.setItem(kept(this.owner), String(since));
    this.changed();
    void this.tell();
  }

  /** Keeps the app told: now, when the log changes, and when the web app is looked at again. */
  follow(store: Store): void {
    store.subscribe(() => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.tell(), WAIT);
    });
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void this.tell());
    void this.tell();
  }

  /** Tells the app what there is, unless it took the same before. */
  async tell(): Promise<void> {
    const { since } = this;
    if (since === undefined) return;
    const message = forHealth(this.log, since);
    const text = JSON.stringify(message);
    if (text === this.told) return;
    this.told = text;
    const answer = (await this.ask({ ask: "workouts", ...message }).catch(() => undefined)) as { there?: unknown; failed?: unknown } | undefined;
    const failed = Array.isArray(answer?.failed) ? answer.failed.length : undefined;
    // What it couldn't save is for the next time.
    if (failed !== 0 && this.told === text) this.told = "";
    if (this.since === undefined) return;
    this.result = typeof answer?.there === "number" && failed !== undefined ? { there: answer.there, failed } : undefined;
    this.changed();
  }
}
