// A made-up device for the tests of the forecasts on a screen: workers that
// the test answers for, a clock and timers that it moves, and a store in memory.
import type { ForecastSetup } from "../src/calc/plans/index.ts";
import type { Job, Points, Update } from "../src/forecast/job.ts";
import type { Saved } from "../src/forecast/kept.ts";
import type { Device } from "../src/forecast/runs.ts";

/** A worker that was started, for the test to speak as. */
export interface Started {
  job: Job;
  cancelled: boolean;
  send(update: Update): void;
  /** Ends it as a worker that got to its end, or with an error. */
  finish(): Promise<void>;
  fail(message: string): Promise<void>;
}

export function madeDevice(workers = 2) {
  const started: Started[] = [];
  const timers: { at: number; work: () => void; cancelled: boolean }[] = [];
  /** Milliseconds, which only the test moves. */
  const clock = { time: 0 };
  const device: Device = {
    workers,
    elapsed: () => clock.time,
    now: () => 1_800_000_000_000 + clock.time,
    start(job, receive) {
      let settle!: (result: boolean | Error) => void;
      const finished = new Promise<boolean>((resolve, reject) => (settle = (result) => (typeof result === "boolean" ? resolve(result) : reject(result))));
      const worker: Started = {
        job,
        cancelled: false,
        send: (update) => void (worker.cancelled || receive(update)),
        finish: async () => {
          settle(true);
          await settled();
        },
        fail: async (message) => {
          settle(new Error(message));
          await settled();
        },
      };
      started.push(worker);
      return {
        finished,
        cancel: () => {
          worker.cancelled = true;
          settle(false);
        },
      };
    },
  };
  return {
    started,
    device,
    get time(): number {
      return clock.time;
    },
    set time(ms: number) {
      clock.time = ms;
    },
    after: (ms: number, work: () => void) => {
      const timer = { at: clock.time + ms, work, cancelled: false };
      timers.push(timer);
      return () => void (timer.cancelled = true);
    },
    /** Moves the clock, and runs the timers that are due. */
    pass(ms: number): void {
      clock.time += ms;
      for (const timer of timers.splice(0)) {
        if (timer.cancelled) continue;
        if (timer.at <= clock.time) timer.work();
        else timers.push(timer);
      }
    },
    /** The workers that are going. */
    get going(): Started[] {
      return started.filter((worker) => !worker.cancelled);
    },
  };
}

/** Lets what waits for a promise go on. */
export async function settled(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** A store in memory, as the platform's Storage keeps what an app saves on the device. */
export function madeSaved(): Saved & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  return {
    values,
    saved: async <T>(name: string) => structuredClone(values.get(name)) as T | undefined,
    save: async (name, value) => void values.set(name, structuredClone(value)),
  };
}

export const setup: ForecastSetup = { start: "2027-01-01", max: "2028-01-01", series: [{ id: "type", name: "Savings", color: "", accountIds: ["a"], history: [{ date: "2026-12-01", balance: 100, quantiles: [] }] }], marklines: [] };

/** A result with so many of 2,000 futures, of which the last is the whole. */
export function points(samples: number, value = 100): Points {
  return { days: [20820, 20850], series: [{ id: "type", mean: Float64Array.of(value, value + 1), quantiles: [] }], reported: 2, samples, of: 2000, done: samples >= 2000 };
}
