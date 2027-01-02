// Photos, manuals and other files that people add. They aren't entities, as
// they're large: what refers to one has its id, and devices fetch the file.
// They aren't in the database either, but in a bucket on Cloudflare, and in a
// folder next to the database elsewhere. The database knows which there are.
import { first } from "./database.ts";
import { Invalid, NotFound, Refusal } from "./errors.ts";
import { DAY, isId, type Store } from "./store.ts";

/** Where the files themselves are kept, by id. */
export interface Bytes {
  put(id: string, data: Uint8Array): Promise<void>;
  /** Undefined if it isn't there. */
  get(id: string): Promise<ReadableStream<Uint8Array> | Uint8Array | undefined>;
  /** Also fine if it isn't there. */
  delete(id: string): Promise<void>;
}

/** Which files an app takes. */
export interface UploadRules {
  /** Where their ids are: the types and the fields that refer to a file. */
  in: [type: string, field: string][];
  /** The largest, in bytes. A whole file is in memory while it arrives, so not more than a few dozen MB. */
  max: number;
  /** The MIME type of a file that the app takes, by what's in it, or undefined for any other. */
  typeOf(data: Uint8Array): string | undefined;
}

/** What the database knows of a file. */
export interface Upload {
  id: string;
  /** A MIME type. */
  type: string;
  /** In bytes. */
  size: number;
}

/**
 * How long a file outlives the last thing that referred to it. Deleting can be
 * undone, and a device may be offline for a while between sending a file and
 * saying what it belongs to.
 */
const UNUSED_LIFE = 30 * DAY;

/** The type of a picture by its contents, or nothing if it's anything but a plain picture. SVG isn't one, as it can hold scripts. */
export function pictureType(data: Uint8Array): string | undefined {
  const start = Buffer.from(data.subarray(0, 14)).toString("latin1");
  if (start.startsWith("ftypavif", 4)) return "image/avif";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("RIFF") && start.startsWith("WEBPVP", 8)) return "image/webp";
  if (/^GIF8[79]a/.test(start)) return "image/gif";
  return undefined;
}

/** A picture or a PDF. Browsers show both without running anything that's in them, under the server's policy. */
export const documentType = (data: Uint8Array): string | undefined =>
  pictureType(data) ?? (Buffer.from(data.subarray(0, 5)).toString("latin1") === "%PDF-" ? "application/pdf" : undefined);

/** Keeps files in memory, for tests. */
export function memoryBytes(): Bytes & { kept: Map<string, Uint8Array> } {
  const kept = new Map<string, Uint8Array>();
  return {
    kept,
    put: async (id, data) => void kept.set(id, data),
    get: async (id) => kept.get(id),
    delete: async (id) => void kept.delete(id),
  };
}

/** An app's files: who may add and read them, and when they go. */
export class Uploads {
  private readonly store: Store;
  private readonly rules: UploadRules;
  /** Undefined where nobody said where files go. Then none can be added. */
  private readonly bytes: Bytes | undefined;
  /** The scopes of what refers to a file, whose id it takes once for each of the app's fields. */
  private readonly scopesWith: string;
  private readonly fields: number;

  constructor(store: Store, rules: UploadRules, bytes: Bytes | undefined) {
    this.store = store;
    this.rules = rules;
    this.bytes = bytes;
    // The names are the app's own, and checked here.
    for (const [type, field] of rules.in) {
      if (store.type(type)?.fields[field]?.kind !== "string") throw new Error(`${type}.${field} can't refer to a file: it isn't a text`);
      // Finds what refers to a file without reading everything there is.
      store.db.all(`CREATE INDEX IF NOT EXISTS uploads_in_${type}_${field} ON entities (json_extract(fields, '$.${field}')) WHERE type = '${type}'`);
    }
    this.scopesWith = rules.in.map(([type, field]) => `SELECT e.scope_id FROM entities e WHERE ${refers(type, field, "?")} AND NOT e.deleted`).join(" UNION ALL ");
    this.fields = rules.in.length;
  }

  private get place(): Bytes {
    if (!this.bytes) throw new Refusal(503, "this server has nowhere to keep files");
    return this.bytes;
  }

  /**
   * Keeps a file under an id that the device made up. A file never changes, so
   * adding it again does nothing. Returns the users who can see something that
   * refers to it, and may have looked for it already.
   */
  async add(user: string, id: string, data: Uint8Array): Promise<string[]> {
    const { db } = this.store;
    if (!isId(id)) throw new Invalid();
    const type = this.rules.typeOf(data);
    if (!type) throw new Refusal(415, "not a file that this app keeps");
    if (!first(db, "SELECT 1 FROM uploads WHERE id = ?", id)) {
      // The file first: a row says that it's there.
      await this.place.put(id, data);
      db.all("INSERT INTO uploads (id, type, size, user_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", id, type, data.length, user, this.store.now());
    }
    const scopes = db.all<{ scope_id: string }>(`SELECT DISTINCT scope_id FROM (${this.scopesWith})`, ...this.times(id));
    return [...new Set(scopes.flatMap(({ scope_id }) => this.store.usersOf(scope_id)))];
  }

  private times(id: string): string[] {
    return new Array<string>(this.fields).fill(id);
  }

  /** Gives a file to who added it, and to everyone who can see something that refers to it. Anyone else is told that there's none. */
  async read(user: string, id: string): Promise<Upload & { body: ReadableStream<Uint8Array> | Uint8Array }> {
    const { db } = this.store;
    const upload = first<{ user_id: string | null }>(db, "SELECT user_id FROM uploads WHERE id = ?", id);
    const sees = () => first(db, `SELECT 1 FROM (${this.scopesWith}) e JOIN access a ON a.scope_id = e.scope_id WHERE a.user_id = ? LIMIT 1`, ...this.times(id), user);
    if (!upload || (upload.user_id !== user && !sees())) throw new NotFound();
    return this.open(id);
  }

  /** Gives a file to whoever asks, so only ask for someone who may have it. */
  async open(id: string): Promise<Upload & { body: ReadableStream<Uint8Array> | Uint8Array }> {
    const upload = first<Upload>(this.store.db, "SELECT id, type, size FROM uploads WHERE id = ?", id);
    const body = upload && (await this.place.get(id));
    if (!body) throw new NotFound();
    return { ...upload, body };
  }

  /** The files that something refers to which a user can see, for a backup. */
  of(user: string): Upload[] {
    return this.store.db.all<Upload>(
      `SELECT DISTINCT u.id, u.type, u.size FROM access a JOIN entities e ON e.scope_id = a.scope_id JOIN uploads u ON ${this.rules.in.map(([type, field]) => `(${refers(type, field, "u.id")})`).join(" OR ")}
       WHERE a.user_id = ? AND NOT e.deleted ORDER BY u.id`,
      user,
    );
  }

  /**
   * Deletes files that nothing has referred to for a while. It has to run
   * regularly, as it's also what notices that a file isn't used.
   */
  async tidy(): Promise<void> {
    const { db } = this.store;
    const now = this.store.now();
    db.all(
      `UPDATE uploads AS u SET unused_since = CASE WHEN u.unused_since IS NULL THEN ? END
       WHERE (u.unused_since IS NULL) = NOT (${this.rules.in
         // The plus has SQLite compare the id as it is, or it wouldn't use the index.
         .map(([type, field]) => `EXISTS (SELECT 1 FROM entities e JOIN scopes s ON s.id = e.scope_id WHERE ${refers(type, field, "+u.id")} AND NOT e.deleted AND s.deleted_at IS NULL)`)
         .join(" OR ")})`,
      now,
    );
    if (!this.bytes) return;
    for (const { id } of db.all<{ id: string }>("SELECT id FROM uploads WHERE unused_since < ?", now - UNUSED_LIFE)) {
      // The row last: while it's there, the next time tries again.
      await this.bytes.delete(id);
      db.all("DELETE FROM uploads WHERE id = ? AND unused_since < ?", id, now - UNUSED_LIFE);
    }
  }
}

/** Whether an entity refers to a file. Written the same everywhere, which is what lets SQLite use the index. */
const refers = (type: string, field: string, id: string): string => `e.type = '${type}' AND json_extract(e.fields, '$.${field}') = ${id}`;

/** Sends a file as what it is. */
export function serveUpload({ type, size, body }: Upload & { body: ReadableStream<Uint8Array> | Uint8Array }): Response {
  return new Response(body as BodyInit, { headers: { "Content-Type": type, "Content-Length": `${size}` } });
}
