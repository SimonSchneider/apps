// The forecasts of this device: every screen asks the same Runs, which starts
// the app's Web Worker for each one that has to be worked out.
import { startWork } from "platform/worker.ts";
import type { Job, Update } from "./job.ts";
import { Kept, type Saved } from "./kept.ts";
import { Runs } from "./runs.ts";

/** Filled in by the build: the name of the worker's script, with a hash of its code. */
declare const WORKER_SCRIPT: string | undefined;

/** Which calculations a kept forecast is of. Another version of the worker doesn't answer with it. */
export const VERSION = typeof WORKER_SCRIPT === "string" ? WORKER_SCRIPT : "";

/**
 * How many forecasts are worked out at once: one processor is left for the
 * page, and no more than four are used, as each worker has its own copy of
 * the economy.
 */
function workers(): number {
  const processors = typeof navigator === "undefined" ? 2 : (navigator.hardwareConcurrency ?? 2);
  return Math.max(1, Math.min(4, processors - 1));
}

export const forecasts = new Runs({
  start: (job, receive) => startWork<Job, Update>(job, receive),
  elapsed: () => performance.now(),
  now: () => Date.now(),
  workers: workers(),
});

/** Keeps finished forecasts in the database of whoever uses the app: `session.storage`. */
export function keepForecastsIn(saved: Saved): void {
  forecasts.kept = new Kept(saved);
}
