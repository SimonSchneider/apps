// The little that cloudflare.ts uses of Cloudflare's runtime. Their own types
// can't be next to those of Node and browsers.
declare module "cloudflare:workers" {
  export class DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env);
    protected ctx: DurableObjectState;
    protected env: Env;
    fetch(request: Request): Promise<Response>;
    alarm(): Promise<void>;
  }
}

interface DurableObjectState {
  storage: DurableObjectStorage;
  waitUntil(promise: Promise<unknown>): void;
}

interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  getAlarm(): Promise<number | null>;
  setAlarm(time: number): Promise<void>;
  /** Not there on other computers. */
  getCurrentBookmark?(): Promise<string>;
  sql: { exec(query: string, ...values: (string | number | null | Uint8Array)[]): { toArray(): Record<string, unknown>[] } };
  transactionSync<T>(f: () => T): T;
}

interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

/** A bucket in R2, as far as files need it. */
interface R2Bucket {
  put(key: string, value: Uint8Array): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream<Uint8Array> } | null>;
  delete(key: string): Promise<void>;
}

/** Another service of the same workerd, such as a folder on its disk. */
interface Fetcher {
  fetch(url: string, init?: RequestInit): Promise<Response>;
}
