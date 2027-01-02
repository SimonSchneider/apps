// An app's Web Worker, for work that would keep the page waiting, such as a
// long calculation. It's web/src/worker.ts, which build.mjs builds as a script
// of its own. The page starts one for each piece of work, and ends it to cancel.

/** Filled in by build.mjs for an app that has web/src/worker.ts. */
declare const WORKER_SCRIPT: string | undefined;

type FromWorker<Out> = { message: Out } | { done: true } | { failed: string };

/**
 * In web/src/worker.ts: what the worker does with the input it was started
 * for. It sends as many messages as it likes, such as progress and results,
 * and is finished when this returns.
 */
export function work<In, Out>(job: (input: In, send: (message: Out) => void) => void | Promise<void>): void {
  const post = (message: FromWorker<Out>) => postMessage(message);
  addEventListener(
    "message",
    async ({ data }: MessageEvent<In>) => {
      try {
        await job(data, (message) => post({ message }));
        post({ done: true });
      } catch (err) {
        post({ failed: err instanceof Error ? err.message : String(err) });
      }
    },
    { once: true },
  );
}

/** Work that a worker is doing. */
export interface Work {
  /** Whether it got to the end, which it doesn't when cancelled. Rejects if the worker failed. */
  finished: Promise<boolean>;
  /** Ends it at once. Nothing more arrives from it. */
  cancel(): void;
}

// The page takes the worker's script with it when it starts, and runs every
// worker from that copy. Otherwise a page that stays open while a new version
// arrives would have no worker: the service worker keeps only the newest files,
// and a newer worker may not understand an older page.
let script: Promise<string> | undefined;

function ownScript(): Promise<string> {
  script ??= (async () => {
    if (typeof WORKER_SCRIPT !== "string") throw new Error("this app has no web/src/worker.ts");
    const res = await fetch(WORKER_SCRIPT);
    if (!res.ok) throw new Error(`${WORKER_SCRIPT}: ${res.status}`);
    return URL.createObjectURL(await res.blob());
  })();
  // If it didn't get here, the next piece of work tries again.
  script.catch(() => (script = undefined));
  return script;
}
if (typeof WORKER_SCRIPT === "string") void ownScript().catch(() => {});

/**
 * On the page: a worker from the app's script that isn't given any work, for a
 * library that talks to its worker in its own way. Whoever takes it ends it.
 */
export async function bareWorker(): Promise<Worker> {
  return new Worker(await ownScript());
}

/** On the page: starts a worker on this input, and passes on what it sends. */
export function startWork<In, Out>(input: In, receive: (message: Out) => void): Work {
  let worker: Worker | undefined;
  let over = false;
  let settle!: (result: boolean | Error) => void;
  const finished = new Promise<boolean>((resolve, reject) => {
    settle = (result) => (typeof result === "boolean" ? resolve(result) : reject(result));
  });
  const end = (result: boolean | Error) => {
    if (over) return;
    over = true;
    worker?.terminate();
    settle(result);
  };
  const failed = (err: unknown) => end(err instanceof Error ? err : new Error(String(err)));
  ownScript()
    .then((url) => {
      if (over) return;
      worker = new Worker(url);
      worker.onmessage = ({ data }: MessageEvent<FromWorker<Out>>) => {
        if (over) return;
        if ("message" in data) receive(data.message);
        else if ("failed" in data) failed(data.failed);
        else end(true);
      };
      worker.onerror = (event) => failed(event.message || "the worker failed");
      worker.postMessage(input);
    })
    .catch(failed);
  return { finished, cancel: () => end(false) };
}
