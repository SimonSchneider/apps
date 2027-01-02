import { HttpError } from "../sync/syncer.ts";
import type { UploadStorage } from "./storage.ts";

/** The parts of the server's API that files need. */
export interface UploadTransport {
  getUpload(id: string): Promise<Blob>;
  putUpload(id: string, data: Blob): Promise<void>;
}

export interface UploadsOptions {
  /** The ids of the files that something refers to now: they're kept, and fetched if they aren't here. */
  used: () => Iterable<string>;
  /** Those that only something unsaved refers to, which stay on the device until that's saved. */
  drafts?: () => string[];
}

/** Files that aren't in use are kept a while, for undo and for what isn't saved yet. */
const KEEP_UNUSED = 24 * 60 * 60 * 1000;

/**
 * Photos, manuals and other files, for use without a connection.
 *
 * What refers to a file only holds its id, and syncs like everything else. The
 * file itself is stored on the device first and sent when there's a
 * connection. Every other file that's in use is fetched ahead of time, so that
 * it's there offline, also on a screen that was never opened. As files never
 * change, there's nothing to merge.
 */
export class Uploads {
  protected readonly storage: UploadStorage;
  private readonly transport: UploadTransport;
  private readonly options: UploadsOptions;
  private readonly urls = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | undefined;
  private wanted = false;
  /** How many files still have to be sent to the server, and whatever else the app counts as waiting. */
  waiting = 0;
  /** How many files that are in use aren't on this device yet. */
  missing = 0;

  constructor(storage: UploadStorage, transport: UploadTransport, options: UploadsOptions) {
    this.storage = storage;
    this.transport = transport;
    this.options = options;
  }

  /** Called when a file has arrived, or when the numbers that wait changed. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Stores a file and returns the id for what refers to it. */
  async add(file: Blob): Promise<string> {
    const id = await this.save(file);
    void this.sync();
    return id;
  }

  /** The file itself, from the server if it isn't here yet. Undefined if neither works. */
  async read(id: string): Promise<Blob | undefined> {
    const file = await this.storage.get(id);
    if (file) return new Blob([file.data], { type: file.type });
    return this.transport.getUpload(id).catch(() => undefined);
  }

  /** Adds files that already have an id, all or none. They're sent with the next sync. */
  async restore(files: { id: string; data: Blob }[]): Promise<void> {
    const here = new Set(await this.storage.ids());
    const added: string[] = [];
    try {
      for (const { id, data } of files) {
        if (here.has(id)) continue;
        await this.storage.put({ id, type: data.type, data: await data.arrayBuffer(), waiting: 1, addedAt: Date.now() });
        added.push(id);
      }
    } catch (err) {
      await this.storage.remove(added);
      throw err;
    }
  }

  /** An address for an <img> or a link, or undefined while the file isn't on this device. */
  async url(id: string): Promise<string | undefined> {
    const file = this.urls.has(id) ? undefined : await this.storage.get(id);
    // Someone else may have asked for it meanwhile.
    if (file && !this.urls.has(id)) this.urls.set(id, URL.createObjectURL(new Blob([file.data], { type: file.type })));
    return this.urls.get(id);
  }

  /** Counts what waits and what's missing, by what's on the device: without the server, so it's right from the start and offline. */
  async check(): Promise<void> {
    await this.count();
    await this.countMissing();
  }

  /** Brings the device and the server up to date, as far as possible. */
  sync(): Promise<void> {
    this.wanted = true;
    this.running ??= this.run().finally(() => (this.running = undefined));
    return this.running;
  }

  private async run(): Promise<void> {
    while (this.wanted) {
      this.wanted = false;
      try {
        await this.check();
        await this.first();
        await this.upload();
        await this.download();
        await this.tidy();
      } catch (err) {
        // Offline, signed out or out of storage. The next sync tries again.
        if (!(err instanceof TypeError || err instanceof HttpError)) console.error("files failed to sync", err);
      }
      await this.countMissing().catch(() => {});
    }
  }

  /** What an app does before files are sent, with each sync. */
  protected async first(): Promise<void> {}

  /** What else waits besides the files to send. */
  protected async alsoWaiting(): Promise<number> {
    return 0;
  }

  private async upload(): Promise<void> {
    for (const id of await this.storage.waiting()) {
      const file = (await this.storage.get(id))!;
      try {
        await this.transport.putUpload(id, new Blob([file.data], { type: file.type }));
      } catch (err) {
        if (!isFinal(err)) throw err;
        console.error("the server refused a file", err);
      }
      await this.storage.put({ ...file, waiting: 0 });
      await this.count();
    }
  }

  private async download(): Promise<void> {
    const here = new Set(await this.storage.ids());
    for (const id of this.used()) {
      if (here.has(id)) continue;
      try {
        const file = await this.transport.getUpload(id);
        await this.storage.put({ id, type: file.type, data: await file.arrayBuffer(), waiting: 0, addedAt: Date.now() });
        this.missing = Math.max(0, this.missing - 1);
        this.changed();
      } catch (err) {
        // Not there: the device that has it is still offline. The server says
        // so when it arrives.
        if (!isFinal(err)) throw err;
      }
    }
  }

  private async tidy(): Promise<void> {
    const used = new Set([...this.used(), ...(this.options.drafts?.() ?? [])]);
    const unused: string[] = [];
    for (const id of await this.storage.ids()) {
      if (used.has(id)) continue;
      const file = await this.storage.get(id);
      if (file && !file.waiting && file.addedAt < Date.now() - KEEP_UNUSED) unused.push(id);
    }
    if (unused.length > 0) await this.storage.remove(unused);
    for (const id of unused) {
      const url = this.urls.get(id);
      if (url) URL.revokeObjectURL(url);
      this.urls.delete(id);
    }
  }

  private used(): Set<string> {
    return new Set([...this.options.used()].filter(Boolean));
  }

  /** Stores a file as waiting for the server, and returns its new id. */
  protected async save(file: Blob): Promise<string> {
    const id: string = crypto.randomUUID();
    await this.storage.put({ id, type: file.type, data: await file.arrayBuffer(), waiting: 1, addedAt: Date.now() });
    return id;
  }

  protected async count(): Promise<void> {
    const waiting = (await this.alsoWaiting()) + (await this.storage.waiting()).length;
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    this.changed();
  }

  private async countMissing(): Promise<void> {
    const here = new Set(await this.storage.ids());
    const missing = [...this.used()].filter((id) => !here.has(id)).length;
    if (missing === this.missing) return;
    this.missing = missing;
    this.changed();
  }

  protected changed(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Whether trying again would give the same answer. */
export function isFinal(err: unknown): boolean {
  return err instanceof HttpError && err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status);
}
