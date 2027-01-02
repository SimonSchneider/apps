// Apple Health and Apple Watch, which only the app for iPhone can reach: ios/
// has it, and shows this web app inside. That app knows nothing about Workout.
// It does the few things it's asked, and what's decided is decided here, where
// it can be tested: what Health should have, and when the watch records.
//
// Health should have every finished workout once. So this lists what's there
// each time, and saves, replaces and deletes the difference. It keeps no list
// of its own, so it doesn't matter on which device a workout was added, moved
// or deleted, or whether the app was installed again. A workout that the watch
// recorded at that time is the better one, with heart rate and calories, and
// then the phone saves none of its own.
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

/**
 * A workout in Apple Health, as the app for iPhone lists it. One that the phone
 * saved for a workout here has that workout's id. The others are the watch's,
 * or another app's.
 */
export interface InHealth {
  start: number;
  end: number;
  by: "phone" | "watch" | "other";
  id?: string;
}

export interface Plan {
  save: HealthWorkout[];
  /** Ids of workouts whose copy by the phone has to go. */
  remove: string[];
  /** How many of the finished workouts Health has as it is. */
  there: number;
  /** Whether the workout that the watch is about to save was left alone. */
  waiting: boolean;
}

const overlap = (a: { start: number; end: number }, b: { start: number; end: number }): number => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** Health keeps times as seconds with a fraction, so they come back a hair off. */
const sameTimes = (a: InHealth, b: HealthWorkout): boolean => Math.abs(a.start - b.start) < 1000 && Math.abs(a.end - b.end) < 1000;

/**
 * What has to happen so that Health has each finished workout once. awaited is
 * a workout that the watch was recording, and is about to save.
 */
export function plan(wanted: ForHealth, inHealth: InHealth[], awaited?: string): Plan {
  const mine = new Map<string, InHealth[]>();
  for (const w of inHealth) if (w.by === "phone" && w.id) mine.set(w.id, [...(mine.get(w.id) ?? []), w]);
  const others = inHealth.filter((w) => w.by !== "phone");
  const remove = new Set(wanted.removed.filter((id) => mine.has(id)));
  const todo: Plan = { save: [], remove: [], there: 0, waiting: false };
  for (const workout of wanted.workouts) {
    const saved = mine.get(workout.id) ?? [];
    // Recorded by the watch, or by another app, for at least half of it.
    if (others.some((o) => overlap(o, workout) * 2 >= workout.end - workout.start)) {
      if (saved.length) remove.add(workout.id);
      todo.there++;
    } else if (workout.id === awaited) todo.waiting = true;
    else if (saved.length === 1 && sameTimes(saved[0]!, workout)) todo.there++;
    // Saving one replaces what the phone saved for it before.
    else todo.save.push(workout);
  }
  todo.remove = [...remove];
  return todo;
}

/** Whether Apple Watch is recording a workout, as far as the phone knows, and what it measures. */
export interface Watch {
  /** starting: the watch was asked, and hasn't answered. lost: it was recording, and the phone no longer hears from it. */
  state: "no" | "starting" | "yes" | "lost";
  /** Beats a minute. */
  heartRate?: number;
  /** Active kilocalories so far. */
  energy?: number;
}

type Keeper = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

const kept = (owner: string): string => `health:${owner}`;
const keptWatch = (owner: string): string => `health:${owner}:watch`;

/** Forgets that someone's workouts were saved to Apple Health from this device, once they sign out. Those in Health stay. */
export function forgetHealth(owner: string): void {
  localStorage.removeItem(kept(owner));
  localStorage.removeItem(keptWatch(owner));
}

/** How long the log has to be left alone before Health is looked at. A workout that's imported is many changes. */
const WAIT = 1000;
/** The watch is started for a workout that just began, and not for one that's picked up later. */
const FRESH = 2 * 60 * 1000;
/** How long the phone waits for the watch's workout to show in Health before it saves its own. It looks every few seconds. */
const AWAIT = 45 * 1000;
const LOOK_AGAIN = 3000;
/** How often the watch is asked how it's going. */
const POLL = 5000;

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Whether this device saves workouts to Apple Health, and doing so with the app for iPhone. */
export class Health {
  /** How many of the finished workouts are in Apple Health, and how many couldn't be saved or deleted last time. Undefined until it's known. */
  result: { there: number; failed: number } | undefined;
  /** What the app for iPhone said when something last went wrong, for whoever wants to find out why. */
  problem: string | undefined;
  watch: Watch = { state: "no" };
  version = 0;
  /** Says what the person has to know at once. */
  say: (text: string) => void = () => {};
  /** What time it is, for tests. */
  now: () => number = Date.now;
  private readonly ask: Ask;
  private readonly log: Log;
  private readonly owner: string;
  private readonly keeper: Keeper;
  private readonly listeners = new Set<() => void>();
  /** The workout for which the watch was last asked to record, whether it did or not. */
  private asked: string | undefined;
  /** What was wanted when Health last had all of it. */
  private settled = "";
  /** The workout that the watch is about to save, and until when that's waited for. */
  private awaited: { id: string; until: number } | undefined;
  private queue: Promise<void> = Promise.resolve();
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

  /** The workout that the watch was asked to record. Kept, so that it's known after the page was loaded again. */
  private get recorded(): string | undefined {
    return this.keeper.getItem(keptWatch(this.owner)) ?? undefined;
  }

  private set recorded(id: string | undefined) {
    if (id) this.keeper.setItem(keptWatch(this.owner), id);
    else this.keeper.removeItem(keptWatch(this.owner));
  }

  /** Asks the person to allow it, which iOS does only the first time. Returns whether workouts are saved from now on. */
  async turnOn(): Promise<boolean> {
    const answer = (await this.ask({ ask: "allow" }).catch(() => undefined)) as { allowed?: unknown } | undefined;
    if (answer?.allowed !== true) return false;
    this.keep(this.now());
    return true;
  }

  /** Saves the workouts from before it was turned on as well. */
  withEarlier(): void {
    this.keep(0);
  }

  /** What's in Apple Health stays there, and a watch that's recording goes on until it's ended there. */
  turnOff(): void {
    this.keeper.removeItem(kept(this.owner));
    this.recorded = undefined;
    this.settled = "";
    this.awaited = undefined;
    clearTimeout(this.timer);
    this.result = undefined;
    this.problem = undefined;
    this.watch = { state: "no" };
    this.changed();
  }

  private keep(since: number): void {
    this.keeper.setItem(kept(this.owner), String(since));
    this.changed();
    void this.sync();
  }

  /** Keeps Health as it should be: now, when the log changes, and when the web app is looked at again. Asks the watch meanwhile. */
  follow(store: Store): void {
    store.subscribe(() => this.later(WAIT, false));
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void this.sync());
    setInterval(() => document.visibilityState === "visible" && this.watch.state !== "no" && void this.listen(), POLL);
    void this.sync();
  }

  private later(wait: number, look: boolean): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(look), wait);
  }

  /**
   * Starts and ends the watch's recording as the workout here begins and ends,
   * and puts Health right. Without look, Health is left alone if nothing
   * changed here since it had everything.
   */
  sync(look = true): Promise<void> {
    this.queue = this.queue.then(async () => {
      const { since } = this;
      if (since === undefined) return;
      await this.withWatch();
      await this.withHealth(since, look);
    });
    return this.queue;
  }

  /** Hears how the watch is doing. */
  private async listen(): Promise<void> {
    const watch = await this.recording();
    if (this.since !== undefined) this.heard(watch);
  }

  private heard(watch: Watch): void {
    const { state, heartRate, energy } = this.watch;
    this.watch = watch;
    if (watch.state !== state || watch.heartRate !== heartRate || watch.energy !== energy) this.changed();
  }

  private async recording(): Promise<Watch> {
    const answer = (await this.ask({ ask: "recording" }).catch(() => undefined)) as { state?: unknown; heartRate?: unknown; energy?: unknown } | undefined;
    const state = answer?.state === "starting" || answer?.state === "yes" || answer?.state === "lost" ? answer.state : "no";
    const { heartRate, energy } = answer ?? {};
    return { state, ...(state !== "no" && typeof heartRate === "number" && { heartRate }), ...(state !== "no" && typeof energy === "number" && { energy }) };
  }

  private async withWatch(): Promise<void> {
    let watch = await this.recording();
    const active = this.log
      .all("session")
      .filter((s) => !s.endedAt)
      .sort((a, b) => b.startedAt - a.startedAt)[0];
    const { recorded } = this;
    if (active) {
      if (watch.state === "no" && this.asked !== active.id && recorded !== active.id && this.now() - active.startedAt < FRESH) {
        // Once for a workout, so that one that was ended on the watch stays ended.
        this.asked = active.id;
        try {
          await this.ask({ ask: "record" });
          this.recorded = active.id;
          watch = await this.recording();
        } catch (err) {
          // No watch, or the app isn't on it. The phone saves the workout itself.
          this.problem = `Apple Watch: ${reason(err)}`;
        }
      }
    } else if (recorded) {
      // Only what was started from here is ended from here: a workout that was started on the watch is the watch's to end.
      const finished = !!this.log.get("session", recorded)?.endedAt;
      if (watch.state !== "no") {
        // What the watch has is kept, unless the workout was thrown away here.
        const answer = (await this.ask({ ask: "stop", save: finished }).catch(() => undefined)) as { stopped?: unknown } | undefined;
        if (answer?.stopped !== true) this.say("Apple Watch couldn’t be reached. End the workout there too.");
        watch = { state: "no" };
      }
      // It takes the watch a moment to save it, and Health another to bring it to the phone.
      if (finished) this.awaited = { id: recorded, until: this.now() + AWAIT };
      this.recorded = undefined;
    }
    if (this.since !== undefined) this.heard(watch);
  }

  private async withHealth(since: number, look: boolean): Promise<void> {
    const wanted = forHealth(this.log, since);
    const key = JSON.stringify(wanted);
    if (this.awaited && this.now() >= this.awaited.until) this.awaited = undefined;
    if (!look && !this.awaited && key === this.settled) return;
    let todo: Plan;
    let failed = 0;
    try {
      const from = wanted.workouts[0]?.start ?? this.now();
      const answer = (await this.ask({ ask: "list", from })) as { workouts?: InHealth[] } | undefined;
      if (!Array.isArray(answer?.workouts)) throw new Error("no list of workouts");
      todo = plan(wanted, answer.workouts, this.awaited?.id);
    } catch (err) {
      if (this.since === undefined) return;
      this.settled = "";
      this.result = undefined;
      this.problem = `Apple Health: ${reason(err)}`;
      return this.changed();
    }
    let { there } = todo;
    const does = async (message: object): Promise<boolean> => {
      try {
        await this.ask(message);
        return true;
      } catch (err) {
        failed++;
        this.problem = `Apple Health: ${reason(err)}`;
        return false;
      }
    };
    for (const id of todo.remove) await does({ ask: "delete", id });
    for (const workout of todo.save) if (await does({ ask: "save", ...workout })) there++;
    if (this.since === undefined) return;
    if (!todo.waiting) this.awaited = undefined;
    // What didn't work, and what the watch hasn't saved yet, is looked at again.
    this.settled = failed || todo.waiting ? "" : key;
    if (todo.waiting) this.later(LOOK_AGAIN, true);
    if (!failed && !this.problem?.startsWith("Apple Watch")) this.problem = undefined;
    this.result = { there, failed };
    this.changed();
  }
}
