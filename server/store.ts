// All synced data, and who may see it. docs/framework.md says how it works.
import { Clock } from "../web/platform/sync/clock.ts";
import { merge, type Lost } from "../web/platform/sync/merge.ts";
import type { Entity, Fields, Json, Op, Rejection, Role, SyncResponse } from "../web/platform/sync/protocol.ts";
import type { Declaration, Declared, Field } from "../web/platform/define.ts";
import type { TypeName, Types } from "../web/platform/schema.ts";
import type { Row } from "../web/platform/sync/store.ts";
import { change, first, type Database } from "./database.ts";
import { Invalid, NotFound } from "./errors.ts";
import { newId } from "./secrets.ts";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** How roles are stored. Higher ones include lower ones, and 0 is none. */
export const ROLES: Role[] = ["viewer", "editor", "owner"];
export const [VIEWER, EDITOR, OWNER] = [1, 2, 3];
export const roleName = (role: number): Role => ROLES[role - 1]!;

/** The one root type that other scopes can be shared with, in apps that have it. */
const HOUSEHOLD = "household";

const PAGE = 500;
/** How far ahead of the server a device's clock may run. A stamp from further ahead would win over every edit until that time came. */
const MAX_SKEW = MINUTE;
/** How long an edit is recognized that a device sends again, and how long a cursor works. */
const REMEMBERED = 90 * DAY;

export const isId = (id: string): boolean => /^[A-Za-z0-9_-]{8,64}$/.test(id);
const STAMP = /^[0-9a-f]{16}-[0-9a-z]{8}$/;

interface Saved {
  id: string;
  type: string;
  scope_id: string;
  seq: number;
  fields: string;
  stamps: string;
}

export const toEntity = (row: Omit<Saved, "seq">): Entity => ({ id: row.id, type: row.type, scope: row.scope_id, fields: JSON.parse(row.fields), stamps: JSON.parse(row.stamps) });

export class Store {
  readonly db: Database;
  readonly schema: Declaration<Record<string, Declared>>;
  /** The time in milliseconds. Tests move it. */
  now: () => number = Date.now;
  /** Stamps the server's own edits. */
  readonly clock = new Clock("server00", () => this.now());
  readonly households: boolean;

  constructor(db: Database, schema: Declaration<Record<string, Declared>>) {
    this.db = db;
    this.schema = schema;
    this.households = Object.hasOwn(schema.declared, HOUSEHOLD);
  }

  transaction<T>(f: () => T): T {
    return this.db.transaction(f);
  }

  /** Throws if the database can't be used. */
  check(): void {
    first(this.db, "SELECT seq FROM sync_state");
  }

  type(name: string): Declared | undefined {
    return Object.hasOwn(this.schema.declared, name) ? this.schema.declared[name] : undefined;
  }

  // Access

  /** The user's role in a scope, or 0 if they can't see it. */
  role(user: string, scope: string): number {
    return first<{ role: number }>(this.db, "SELECT coalesce(max(role), 0) AS role FROM access WHERE scope_id = ? AND user_id = ?", scope, user)!.role;
  }

  /**
   * Everyone who should sync when the scope or its sharing changes. For a
   * household that is its members, who also gain or lose everything that's
   * shared with it.
   */
  usersOf(scope: string): string[] {
    return this.db.all<{ user_id: string }>("SELECT DISTINCT user_id FROM access WHERE scope_id = ?", scope).map((r) => r.user_id);
  }

  /** Lets a household of the user's into a scope. */
  grantHousehold(user: string, scope: string, household: string, role: number): void {
    const types = first<{ scope: string; household: string }>(this.db, "SELECT s.type AS scope, h.type AS household FROM scopes s, scopes h WHERE s.id = ? AND h.id = ?", scope, household);
    if (!types) throw new NotFound();
    // Households don't nest: that keeps access one step deep.
    if (types.scope === HOUSEHOLD || types.household !== HOUSEHOLD) throw new Invalid();
    if (!this.role(user, household)) throw new NotFound();
    this.db.all("INSERT INTO grants (scope_id, household_id, role) VALUES (?, ?, ?) ON CONFLICT (scope_id, household_id) DO UPDATE SET role = excluded.role", scope, household, role);
  }

  // Syncing

  /** Makes the user's edits and returns what they're missing, along with the users who should sync because of those edits. */
  sync(user: string, ops: Op[], cursors: Map<string, number>): { response: SyncResponse; affected: string[] } {
    return this.transaction(() => {
      const { results, affected } = this.edit(user, ops);
      return { response: { results, ...this.pull(user, cursors), now: this.now() }, affected };
    });
  }

  /** Makes edits, if the user may. It has to be in a transaction. */
  edit(user: string, ops: Op[]): { results: Rejection[]; affected: string[] } {
    const affected: string[] = [];
    const touched = new Set<string>();
    const results = ops.map((op) => {
      const { rejection, changed } = this.apply(user, op, affected);
      if (changed) touched.add(op.scope);
      return rejection;
    });
    for (const scope of touched) affected.push(...this.usersOf(scope));
    return { results, affected };
  }

  /** affected gets who should hear about the edit although they can't see it anymore, and changed is for everyone else. */
  private apply(user: string, op: Op, affected: string[]): { rejection: Rejection; changed?: boolean } {
    const type = this.type(op.type);
    if (!type || !isId(op.id) || !STAMP.test(op.stamp) || !!type.root !== (op.id === op.scope)) return { rejection: "invalid" };
    if (Object.keys(op.fields).length === 0) return { rejection: "invalid" };
    for (const values of [op.fields, op.was, op.add, op.take]) if (values && !fits(type, values)) return { rejection: "invalid" };

    const row = first<Saved>(this.db, "SELECT id, type, scope_id, seq, fields, stamps FROM entities WHERE id = ?", op.id);
    if (type.root && !row && op.create) this.createScope(user, op);
    const role = this.role(user, op.scope);
    const deletesScope = !!type.root && op.fields["deleted"] === true;
    if (role < (deletesScope ? OWNER : EDITOR)) return { rejection: "forbidden" };
    if (row && (row.type !== op.type || row.scope_id !== op.scope)) return { rejection: "conflict" };

    const combines = type.partOf !== undefined || this.schema.merging[op.type] !== undefined;
    // Combining twice would add twice, if the device never got our answer.
    if (op.was && Object.keys(op.was).length > 0 && combines && !this.firstTime(op.stamp)) return { rejection: "" };

    const entity = row ? toEntity(row) : { id: op.id, type: op.type, scope: op.scope, fields: {}, stamps: {} };
    const ahead = Number.parseInt(op.stamp.slice(0, 12), 16) > this.now() + MAX_SKEW;
    const { changed, lost } = merge(this.schema, entity, ahead ? { ...op, stamp: this.clock.next() } : op);
    this.keep(type, entity, lost);
    if (!changed) return { rejection: "", changed: lost.length > 0 };
    this.save(entity);
    if (deletesScope && entity.fields["deleted"] === true) {
      affected.push(...this.usersOf(op.scope)); // nobody has access once it's gone
      this.db.all("UPDATE scopes SET deleted_at = ? WHERE id = ?", this.now(), op.scope);
    }
    return { rejection: "", changed: true };
  }

  /** Notes that an edit arrived, and returns whether it's new. */
  private firstTime(stamp: string): boolean {
    this.db.all("DELETE FROM merged_edits WHERE at < ?", this.now() - REMEMBERED);
    return change(this.db, "INSERT INTO merged_edits (stamp, at) VALUES (?, ?) ON CONFLICT DO NOTHING", stamp, this.now()) > 0;
  }

  /** Saves what was lost in merging, for people to choose from. */
  private keep(type: Declared, e: Entity, lost: Lost[]): void {
    const about = type.partOf === undefined ? e.id : e.fields[type.partOf];
    if (!about) return;
    for (const { field, value } of lost) {
      const fields: Fields = { about, entity: e.id, kind: e.type, field, value: String(value), at: this.now() };
      const stamp = this.clock.next();
      this.save({ id: newId(), type: "overwritten", scope: e.scope, fields, stamps: Object.fromEntries(Object.keys(fields).map((name) => [name, stamp])) });
    }
  }

  private createScope(user: string, op: Op): void {
    this.db.all("INSERT INTO scopes (id, type, created_at) VALUES (?, ?, ?)", op.id, op.type, this.now());
    this.db.all("INSERT INTO grants (scope_id, user_id, role) VALUES (?, ?, ?)", op.id, user, OWNER);
    if (!op.household || !this.households) return;
    try {
      this.grantHousehold(user, op.id, op.household, EDITOR);
    } catch (err) {
      // They left the household while offline. Better a private list than a lost one.
      if (!(err instanceof NotFound || err instanceof Invalid)) throw err;
    }
  }

  /** Writes an entity as it is now, so that everyone who can see it gets it. */
  save(e: Entity): void {
    const { seq } = first<{ seq: number }>(this.db, "UPDATE sync_state SET seq = seq + 1 RETURNING seq")!;
    this.db.all(
      `INSERT INTO entities (id, type, scope_id, seq, deleted, fields, stamps) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, deleted = excluded.deleted, fields = excluded.fields, stamps = excluded.stamps`,
      e.id, e.type, e.scope, seq, e.fields["deleted"] === true, JSON.stringify(e.fields), JSON.stringify(e.stamps),
    );
  }

  /**
   * What a scope has of one type and isn't deleted, as screens see it: with
   * every field. It doesn't ask who wants to know, which is up to the caller.
   */
  rowsIn<T extends TypeName>(scope: string, type: T): Row<T>[] {
    return this.db.all<{ id: string; fields: string }>("SELECT id, fields FROM entities WHERE scope_id = ? AND type = ? AND NOT deleted ORDER BY id", scope, type).map(({ id, fields }) => {
      const known = Object.entries(JSON.parse(fields) as Fields).filter(([, value]) => value !== null);
      return { ...(this.schema.defaults as Types)[type], ...Object.fromEntries(known), id, type, scope };
    });
  }

  /** All that the user can see. */
  everything(user: string): Pick<SyncResponse, "scopes" | "changes"> {
    return this.transaction(() => this.pull(user, new Map(), 1e9));
  }

  /** What the user can see now, and what changed there since the cursors. */
  private pull(user: string, cursors: Map<string, number>, page = PAGE): Pick<SyncResponse, "scopes" | "changes" | "more"> {
    const { seq } = first<{ seq: number }>(this.db, "SELECT seq FROM sync_state")!;
    const households = this.households ? "(SELECT json_group_array(g.household_id) FROM grants g WHERE g.scope_id = s.id AND g.household_id IN (SELECT scope_id FROM mine))" : "'[]'";
    const visible = this.db.all<{ id: string; type: string; role: number; members: number; households: string }>(
      `WITH mine AS (SELECT scope_id, max(role) AS role FROM access WHERE user_id = ? GROUP BY scope_id)
       SELECT s.id, s.type, mine.role, (SELECT count(DISTINCT a.user_id) FROM access a WHERE a.scope_id = s.id) AS members, ${households} AS households
       FROM mine JOIN scopes s ON s.id = mine.scope_id
       ORDER BY s.created_at, s.id`,
      user,
    );
    // Most scopes share the same position, so each cursor is looked up only once.
    const positions = new Map([[0, 0]]);
    const handles = new Map([[0, 0]]);
    const changes: Entity[] = [];
    let more = false;
    const scopes = visible.map((s) => {
      const cursor = cursors.get(s.id) ?? 0;
      let after = positions.get(cursor);
      if (after === undefined) {
        after = first<{ seq: number }>(this.db, "SELECT seq FROM sync_cursors WHERE cursor = ?", cursor)?.seq ?? 0;
        positions.set(cursor, after);
        if (after > 0) handles.set(after, cursor);
      }
      // Missing, legacy and expired cursors, and those from a discarded branch
      // of a restored database, all need a new snapshot.
      const reset = after === 0;
      const room = page - changes.length;
      // One more than fits tells a full page from the end.
      const rows = this.db.all<Saved>("SELECT id, type, scope_id, seq, fields, stamps FROM entities WHERE scope_id = ? AND seq > ? AND NOT (deleted AND ?) ORDER BY seq LIMIT ?", s.id, after, reset, room + 1);
      let next = seq;
      if (rows.length > room) {
        rows.length = room;
        more = true;
        next = rows.at(-1)?.seq ?? after;
      }
      let handle = handles.get(next);
      if (handle === undefined) handles.set(next, (handle = this.cursorFor(next)));
      for (const row of rows) changes.push(toEntity(row));
      return { id: s.id, type: s.type, role: roleName(s.role), members: s.members, households: JSON.parse(s.households) as string[], cursor: handle, reset };
    });
    return { scopes, changes, more };
  }

  // Cursors are numbers, as they always were. Bit 52 keeps them away from the
  // sequence numbers that they once were, with 52 random bits below it.
  private cursorFor(seq: number): number {
    const known = first<{ cursor: number }>(this.db, "SELECT cursor FROM sync_cursors WHERE seq = ?", seq);
    if (known) return known.cursor;
    this.db.all("DELETE FROM sync_cursors WHERE issued_at < ?", this.now() - REMEMBERED);
    return first<{ cursor: number }>(this.db, "INSERT INTO sync_cursors (seq, cursor, issued_at) VALUES (?, (1 << 52) | (random() & ((1 << 52) - 1)), ?) RETURNING cursor", seq, this.now())!.cursor;
  }
}

/** Whether an edit's values are such as the type has. */
function fits(type: Declared, values: Fields): boolean {
  return Object.entries(values).every(([name, value]) => {
    if (name === "deleted") return value === null || typeof value === "boolean";
    return Object.hasOwn(type.fields, name) && isFor(type.fields[name]!, value);
  });
}

function isFor({ kind, max }: Field, value: Json): boolean {
  if (value === null) return true;
  switch (kind) {
    case "string":
    case "ref":
      return typeof value === "string" && value.length <= max;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "bool":
      return typeof value === "boolean";
  }
}
