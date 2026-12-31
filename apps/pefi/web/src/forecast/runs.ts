// The forecasts that are being worked out on this device, and those that are
// done. Whoever asks for the same forecast gets the same run, and a run that
// nobody waits for anymore is ended. A finished one is remembered while the
// app is open, and kept on the device for the next time.
//
// Nothing here is a hook or starts a real worker, so that a test runs it:
// device.ts has the app's own, and useForecast.ts the hook.
import type { ForecastSetup } from "../calc/plans/index.ts";
import type { TaxQuestion } from "../tax/answers.ts";
import type { Job, Points, Update } from "./job.ts";
import type { Finished, Kept } from "./kept.ts";

/** A forecast as far as it is known. */
export interface Run {
  /**
   * "waiting" while the device's store is asked for it, or other forecasts
   * are worked out first. "failed" has `error`.
   */
  readonly status: "waiting" | "running" | "done" | "failed";
  readonly setup?: ForecastSetup;
  readonly points?: Points;
  /** What was asked of Skatteverket's data and isn't on the device. */
  readonly missing: readonly TaxQuestion[];
  /** How long it took on this device, in milliseconds, once it is done. */
  readonly tookMs?: number;
  /** When it was finished, in milliseconds since 1970. */
  readonly at?: number;
  /** Whether it was worked out before the app was opened, and kept. */
  readonly kept?: boolean;
  /** Why there is no forecast: pefigo's own text. */
  readonly error?: string;
}

/** What a worker is to this file: `startWork` of the platform. */
export interface Working {
  finished: Promise<boolean>;
  cancel(): void;
}

/** The device, which a test replaces. */
export interface Device {
  start(job: Job, receive: (update: Update) => void): Working;
  /** Milliseconds that only go forward, for how long a run took. */
  elapsed(): number;
  /** Milliseconds since 1970. */
  now(): number;
  /** How many forecasts are worked out at once. More wait their turn. */
  readonly workers: number;
}

/** How many finished forecasts are remembered while the app is open. */
const REMEMBERED = 48;

interface Entry {
  readonly key: string;
  readonly job: () => Job;
  run: Run;
  readonly listeners: Set<(run: Run) => void>;
  work?: Working;
  /** Which of its runs is going: one that was ended says nothing more. */
  turn?: object;
  started?: number;
}

const WAITING: Run = { status: "waiting", missing: [] };

export class Runs {
  /** Where finished forecasts are kept on the device. Without it, only while the app is open. */
  kept: Kept | undefined;
  private readonly device: Device;
  private readonly entries = new Map<string, Entry>();
  private readonly queue: Entry[] = [];
  private readonly done = new Map<string, Run>();
  private working = 0;

  constructor(device: Device, kept?: Kept) {
    this.device = device;
    this.kept = kept;
  }

  /** A finished forecast that is remembered, which is there without waiting. */
  remembered(key: string): Run | undefined {
    return this.done.get(key);
  }

  /**
   * Asks for a forecast, and is told how it goes, from now on. `job` is only
   * called if it has to be worked out. Returns how to stop waiting, which
   * ends the run if nobody else waits for it.
   */
  watch(key: string, job: () => Job, listener: (run: Run) => void): () => void {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { key, job, run: WAITING, listeners: new Set() };
      this.entries.set(key, entry);
      this.begin(entry);
    }
    entry.listeners.add(listener);
    listener(entry.run);
    const watched = entry;
    return () => {
      watched.listeners.delete(listener);
      if (watched.listeners.size === 0 && this.entries.get(key) === watched) this.drop(watched);
    };
  }

  /** Works a failed forecast out once more, for those who wait for it. */
  again(key: string): void {
    const entry = this.entries.get(key);
    if (entry?.run.status !== "failed") return;
    this.tell(entry, WAITING);
    this.enqueue(entry);
  }

  private begin(entry: Entry): void {
    const remembered = this.done.get(entry.key);
    if (remembered) {
      this.remember(entry.key, remembered);
      entry.run = remembered;
      return;
    }
    if (!this.kept) return this.enqueue(entry);
    this.kept.read(entry.key).then(
      (finished) => {
        if (this.entries.get(entry.key) !== entry) return;
        if (!finished) return this.enqueue(entry);
        const run: Run = { status: "done", ...finished, kept: true };
        this.remember(entry.key, run);
        this.tell(entry, run);
      },
      (err) => {
        console.error("kept forecasts", err);
        if (this.entries.get(entry.key) === entry) this.enqueue(entry);
      },
    );
  }

  private enqueue(entry: Entry): void {
    this.queue.push(entry);
    this.next();
  }

  private next(): void {
    while (this.working < this.device.workers && this.queue.length > 0) this.start(this.queue.shift()!);
  }

  private start(entry: Entry): void {
    this.working++;
    entry.started = this.device.elapsed();
    this.tell(entry, { status: "running", missing: [] });
    const turn = {};
    entry.turn = turn;
    const work = this.device.start(entry.job(), (update) => {
      if (entry.turn !== turn) return;
      if ("setup" in update) this.tell(entry, { ...entry.run, setup: update.setup, missing: update.missing });
      else if ("points" in update) this.tell(entry, { ...entry.run, points: update.points });
      else this.tell(entry, { ...entry.run, missing: update.missing });
    });
    entry.work = work;
    const ended = (run: Run | undefined) => {
      if (entry.turn !== turn) return;
      entry.turn = entry.work = undefined;
      this.working--;
      if (run) this.tell(entry, run);
      this.next();
    };
    work.finished.then(
      (whole) => {
        const { setup, points, missing } = entry.run;
        // A run that was cancelled is over for good, and so is one that ended without an answer.
        if (!whole) return ended(undefined);
        if (!setup || !points) return ended({ status: "failed", missing, error: "The forecast ended without a result." });
        const finished: Finished = { setup, points, missing, tookMs: this.device.elapsed() - entry.started!, at: this.device.now() };
        const run: Run = { status: "done", ...finished };
        this.remember(entry.key, run);
        // With tax answers missing, the next one has them and another key: this one is of no use later.
        if (missing.length === 0) this.kept?.write(entry.key, finished).catch((err) => console.error("kept forecasts", err));
        ended(run);
      },
      (err: unknown) => ended({ status: "failed", missing: entry.run.missing, error: err instanceof Error ? err.message : String(err) }),
    );
  }

  /** Nobody waits for it anymore. */
  private drop(entry: Entry): void {
    this.entries.delete(entry.key);
    const queued = this.queue.indexOf(entry);
    if (queued >= 0) this.queue.splice(queued, 1);
    if (!entry.turn) return;
    const work = entry.work;
    entry.turn = entry.work = undefined;
    this.working--;
    work?.cancel();
    this.next();
  }

  private remember(key: string, run: Run): void {
    this.done.delete(key);
    this.done.set(key, run);
    // The one that wasn't asked for the longest is the first.
    if (this.done.size > REMEMBERED) this.done.delete(this.done.keys().next().value!);
  }

  private tell(entry: Entry, run: Run): void {
    entry.run = run;
    for (const listener of [...entry.listeners]) listener(run);
  }
}
