import { newDeviceId } from "platform/sync/clock.ts";
import type { Entity, Fields, Op } from "platform/sync/protocol.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { defaults } from "../schema.gen.ts";
import { entityId, fromFields, fromRecord, logId, recordId, stampTime, toFields, toRecord, type LogRecord, type RecordType } from "./records.ts";
import type { Exercise, Routine, Session, WorkoutSet } from "./types.ts";

export interface Things {
  exercise: Exercise;
  session: Session;
  set: WorkoutSet;
  routine: Routine;
}

/** Something to write. Without an id it's new. */
export type Change = { [T in RecordType]: { type: T } & Partial<Things[T]> }[RecordType];

/** What came of importing a file. */
export interface Imported {
  /** How many things are new or changed. */
  changed: number;
  /** How many aren't anything that the app knows. */
  unreadable: number;
}

/**
 * Everything someone logged, by the ids that exports have. It reads and writes
 * the store, where a person has one log and other ids.
 */
export class Log {
  readonly id: string;
  private readonly store: Store;
  /** Rows as they are for the app. The store makes a new one for every change. */
  private readonly seen = new WeakMap<object, unknown>();
  private lists: Partial<{ [T in RecordType]: Things[T][] }> = {};
  private version = -1;

  constructor(store: Store) {
    this.store = store;
    this.id = logId(store.userId);
  }

  /** Everything of a type, in no particular order. Don't change it. */
  all<T extends RecordType>(type: T): Things[T][] {
    if (this.version !== this.store.version) {
      this.lists = {};
      this.version = this.store.version;
    }
    return ((this.lists as Record<T, Things[T][]>)[type] ??= this.store.all(type, this.id).map((row) => this.thing(type, row)));
  }

  get<T extends RecordType>(type: T, id: string | null | undefined): Things[T] | undefined {
    const row = id ? this.store.get(type, entityId(this.id, id)) : undefined;
    return row && this.thing(type, row);
  }

  private thing<T extends RecordType>(type: T, row: Row<T>): Things[T] {
    let thing = this.seen.get(row);
    if (!thing) {
      const { key } = row as unknown as { key: string };
      this.seen.set(row, (thing = { ...fromFields(type, row as unknown as Fields), id: recordId({ id: row.id, key }) }));
    }
    return thing as Things[T];
  }

  /** Makes something new, or changes what's there. Returns its id. */
  put<T extends RecordType>(type: T, fields: Partial<Things[T]>): string {
    return this.putAll([{ ...fields, type } as Change])[0]!;
  }

  /**
   * Several at once, saved together. Only what differs is written, so that
   * changes to the rest of it elsewhere survive. What was deleted comes back, as
   * it's given.
   */
  putAll(changes: Change[]): string[] {
    const ids: string[] = [];
    const ops: Op[] = [];
    for (const { type, id: known, ...given } of changes) {
      const id = known ?? crypto.randomUUID();
      ids.push(id);
      const before = this.store.entity(entityId(this.id, id));
      const deleted = before?.fields["deleted"] === true;
      let fields = toFields(type, given);
      if (!before || deleted) {
        if (deleted) fields = { ...Object.fromEntries(Object.keys(defaults[type]).map((name) => [name, null])), ...fields };
        // It may have been deleted without this device knowing.
        if (known) fields["deleted"] = false;
        const key = fromRecord(this.id, { id, type })!.fields["key"];
        if (key !== undefined) fields["key"] = key;
      } else {
        for (const [name, value] of Object.entries(fields)) if ((before.fields[name] ?? null) === value) delete fields[name];
      }
      if (Object.keys(fields).length > 0) ops.push({ type, id: entityId(this.id, id), scope: this.id, fields, stamp: this.store.clock.next() });
    }
    this.write(ops);
    return ids;
  }

  remove(ids: string[]): void {
    const found = ids.flatMap((id) => this.store.entity(entityId(this.id, id)) ?? []);
    this.write(found.filter((e) => e.fields["deleted"] !== true).map((e) => ({ type: e.type, id: e.id, scope: e.scope, fields: { deleted: true }, stamp: this.store.clock.next() })));
  }

  private write(ops: Op[]): void {
    if (ops.length === 0) return;
    // The first edit makes the log. Its stamp is the lowest, as edits are sent in
    // the order of their stamps, and imported ones can be old.
    if (!this.store.scope(this.id)) {
      const createdAt = Date.now();
      ops = [{ type: "log", id: this.id, scope: this.id, fields: { createdAt }, create: true, stamp: `${"0".repeat(16)}-${this.store.clock.device}` }, ...ops];
    }
    this.store.apply(ops);
  }

  /** For a file, deleted things included. */
  export(): LogRecord[] {
    return this.store
      .entities()
      .filter((e) => e.scope === this.id && e.id !== this.id)
      .map(toRecord);
  }

  /**
   * Takes in the records of a file. What's newer wins, so that importing the
   * same file again, or an old one, changes nothing. A tie goes to the one that's
   * deleted.
   */
  import(records: unknown[]): Imported {
    const known = new Map(this.store.entities().map((e) => [e.id, latest(e)]));
    const now = Date.now();
    const device = newDeviceId();
    const counters = new Map<number, number>();
    const ops: Op[] = [];
    let changed = 0;
    let unreadable = 0;
    for (const record of records) {
      const r = fromRecord(this.id, record);
      if (!r) {
        unreadable++;
        continue;
      }
      const at = Math.min(r.updatedAt, now);
      const deleted = r.fields["deleted"] === true;
      const mine = known.get(r.id);
      if (mine && (at < mine.at || (at === mine.at && (mine.deleted || !deleted)))) continue;
      if (mine || !deleted) changed++; // else it was deleted before we heard of it
      known.set(r.id, { at, deleted });
      // Edits need stamps of their own, and many records are from the same moment.
      const counter = (counters.get(at) ?? 0) + 1;
      counters.set(at, counter);
      const stamp = `${at.toString(16).padStart(12, "0")}${counter.toString(16).padStart(4, "0")}-${device}`;
      ops.push({ type: r.type, id: r.id, scope: this.id, fields: r.fields, stamp });
    }
    this.write(ops);
    return { changed, unreadable };
  }
}

function latest(e: Entity): { at: number; deleted: boolean } {
  const at = Math.max(0, ...Object.values(e.stamps).map(stampTime));
  return { at, deleted: e.fields["deleted"] === true };
}
