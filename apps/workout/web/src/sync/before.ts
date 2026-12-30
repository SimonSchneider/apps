// Brings over what the app before this one kept on this device. It had
// databases of its own, with records as exports have them:
//
//   workout              of the first account here, or of nobody yet
//   workout-<account>    of any other
//
// Those are only read, and stay as they are. Each change that hadn't reached the
// server gets into the new database with the time that it was made at. The rest
// is there from the start too, so that the first start works without a
// connection, until the first sync brings what the server has.
import type { Entity, Op, Scope } from "platform/sync/protocol.ts";
import { Storage } from "platform/sync/storage.ts";
import type { User } from "../api.ts";
import { data } from "../data.ts";
import type { Log } from "../log/log.ts";
import { fromRecord, logId } from "../log/records.ts";
import { LOCAL } from "platform/sync/local.ts";

const FIRST = "workout";
/** What this file remembers. The other keys are the old app's. */
const KEY = "workout.before";

interface Memory {
  /** Whose account the old app's page was for has been looked up. */
  opened?: boolean;
  /** Who got what was logged before anyone had signed in. */
  taken?: string;
  /** By database, the time of the latest change that was brought over. */
  done?: Record<string, number>;
  /** By account, the ids of what was brought over and that they haven't been told of yet. */
  untold?: Record<string, Came | undefined>;
  /** Databases with changes that couldn't be, and that nobody was told of yet. */
  left?: string[];
  /** How many changes wait for someone else to sign in, as was last said. */
  waiting?: number;
}

interface Came {
  workouts: string[];
  others: string[];
}

/** A record of the old app. What's in there is unknown until fromRecord has read it. */
interface OldRecord {
  updatedAt?: unknown;
  dirty?: unknown;
  type?: unknown;
  id?: unknown;
  sessionId?: unknown;
}

/** What someone should hear of it. */
export interface Brought {
  workouts: number;
  /** Changes that weren't in a workout, such as to a routine. */
  others: number;
  /** Everything of the databases with changes that couldn't be read, for a file. */
  unreadable: OldRecord[];
  /** Whether there's a database that couldn't be opened. */
  broken: boolean;
  /** Changes that wait for another account to sign in. */
  waiting: number;
  /** To call once they've heard it. */
  told: () => void;
}

function read<T>(key: string): T | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

const remember = (more: Memory) => localStorage.setItem(KEY, JSON.stringify({ ...read<Memory>(KEY), ...more }));

const syncKey = (db: string) => `workout.sync${db.slice(FIRST.length).replace(/^-/, ".")}`;

/** Whose a database is: an account's, undefined before anyone signed in, or null if there's no telling. */
function ownerOf(db: string): string | undefined | null {
  if (db !== FIRST) return db.slice(FIRST.length + 1);
  const sync = read<{ account?: string }>(syncKey(db));
  return sync ? (sync.account ?? null) : undefined;
}

/**
 * The account that the old app showed when it was last open, even if it was
 * signed out. Only once, as after that people sign in and out here.
 */
export function userBefore(): User | undefined {
  if (read<Memory>(KEY)?.opened) return undefined;
  remember({ opened: true });
  const id = ownerOf(localStorage.getItem("workout.db") ?? FIRST);
  return id ? { id, name: "", email: "" } : undefined;
}

/** All records of a database, or undefined if there's no such one. */
function load(name: string): Promise<OldRecord[] | undefined> {
  return new Promise((resolve, reject) => {
    let missing = false;
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      missing = true;
      req.transaction!.abort(); // don't make one
    };
    req.onerror = () => (missing ? resolve(undefined) : reject(req.error));
    req.onsuccess = () => {
      const db = req.result;
      try {
        const all = db.transaction("records").objectStore("records").getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = () => reject(all.error);
      } catch (err) {
        reject(err);
      } finally {
        db.close(); // once the reading is done
      }
    };
  });
}

function databases(): string[] {
  const names = new Set([FIRST]);
  for (const key of Object.keys(localStorage)) if (key.startsWith("workout.sync.")) names.add(`${FIRST}-${key.slice("workout.sync.".length)}`);
  return [...names];
}

const timeOf = (r: OldRecord) => (typeof r.updatedAt === "number" ? r.updatedAt : 0);

/** What the old app has here for someone, from `readBefore`. */
export interface Before {
  own: { db: string; records: OldRecord[]; unsent: OldRecord[] }[];
  unclear: { db: string; records: OldRecord[] }[];
  broken: boolean;
  waiting: number;
}

export async function readBefore(owner: string): Promise<Before> {
  const memory = read<Memory>(KEY) ?? {};
  const before: Before = { own: [], unclear: [], broken: false, waiting: 0 };
  for (const db of databases()) {
    let records: OldRecord[] | undefined;
    try {
      records = await load(db);
    } catch (err) {
      console.error(`can't read the database ${db}`, err);
      before.broken = true;
    }
    if (!records) continue;
    const news = records.filter((r) => r.dirty && timeOf(r) > (memory.done?.[db] ?? -1));
    const whose = ownerOf(db);
    // What was logged here before anyone signed in goes to the first who does.
    const mine = whose === undefined ? !memory.taken || memory.taken === owner || memory.taken === LOCAL : whose === owner;
    if (mine) {
      if (whose === undefined && records.length > 0) remember({ taken: owner });
      before.own.push({ db, records, unsent: news });
    } else if (whose === null) {
      if (news.length > 0) before.unclear.push({ db, records });
    } else before.waiting += news.length;
  }
  return before;
}

/**
 * Fills a new database with what the old app had from the server. It's not for
 * sending, and what the server has replaces it with the first sync.
 */
export async function fillFrom(before: Before, owner: string): Promise<void> {
  if (owner === LOCAL) return;
  // Opened apart, as the store has to find out that there was a change.
  const storage = await Storage.open(data, owner);
  try {
    const snapshot = await storage.load();
    if (snapshot && !snapshot.scopes.length && !snapshot.outbox.length) await fill(before, storage, owner);
  } finally {
    storage.close();
  }
}

async function fill(before: Before, storage: Storage, owner: string): Promise<void> {
  const log = logId(owner);
  const now = Date.now();
  const stamp = (ms: number) => `${Math.min(ms, now).toString(16).padStart(12, "0")}0000-00000000`;
  const entities = before.own.flatMap(({ records }) =>
    records.flatMap((record): Entity[] => {
      const r = record.dirty ? undefined : fromRecord(log, record);
      if (!r) return [];
      return [{ id: r.id, type: r.type, scope: log, fields: r.fields, stamps: Object.fromEntries(Object.keys(r.fields).map((name) => [name, stamp(r.updatedAt)])) }];
    }),
  );
  if (entities.length === 0) return;
  const createdAt = now;
  entities.push({ id: log, type: "log", scope: log, fields: { createdAt }, stamps: { createdAt: stamp(0) } });
  const scope: Scope = { id: log, type: "log", role: "owner", members: 1, households: [], cursor: 0 };
  // In case the server has no log for them, which it would otherwise make with the first edit.
  const create: Op = { type: "log", id: log, scope: log, fields: { createdAt }, create: true, stamp: stamp(0) };
  await storage.addOps([create]);
  await storage.applyUpdate({ done: [], cleared: [], entities, scopes: [scope], clockOffset: 0 });
}

/** Brings the unsent changes over. Returns what to tell about it, if anything. */
export async function bringOver(before: Before, log: Log, saved: () => Promise<void>): Promise<Brought | undefined> {
  const memory = read<Memory>(KEY) ?? {};
  const done = { ...memory.done };
  const left = new Set([...(memory.left ?? []), ...before.unclear.map(({ db }) => db)]);
  const workouts = new Set(memory.untold?.[log.id]?.workouts);
  const others = new Set(memory.untold?.[log.id]?.others);
  for (const { db, unsent } of before.own) {
    if (unsent.length === 0) continue;
    const readable = unsent.filter((r) => fromRecord(log.id, r));
    if (log.import(readable).changed > 0) {
      for (const r of readable) {
        if (r.type === "session") workouts.add(String(r.id));
        else if (r.type === "set") workouts.add(String(r.sessionId));
        else others.add(String(r.id));
      }
    }
    if (readable.length < unsent.length) left.add(db);
    done[db] = Math.max(...unsent.map(timeOf));
  }
  // Before saving, as nothing counts as new once it's saved.
  const untold = (came?: Came) => ({ ...read<Memory>(KEY)?.untold, [log.id]: came });
  remember({ untold: untold({ workouts: [...workouts], others: [...others] }) });
  await saved(); // if this fails, it's all tried again the next time
  remember({ done, left: [...left] });
  const { waiting, broken } = before;
  const unreadable = [...before.own, ...before.unclear].filter(({ db }) => left.has(db)).flatMap(({ records }) => records.map(({ dirty: _, ...r }) => r));
  if (!workouts.size && !others.size && !unreadable.length && !broken && waiting <= (memory.waiting ?? 0)) return undefined;
  const told = () => {
    for (const { db, records } of before.unclear) done[db] = Math.max(...records.map(timeOf));
    remember({ done, left: [], waiting, untold: untold() });
  };
  return { workouts: workouts.size, others: others.size, unreadable, broken, waiting, told };
}
