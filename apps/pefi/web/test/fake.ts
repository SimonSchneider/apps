// The server's part of syncing, for the tests of what an import writes: it
// takes what the real one takes and turns down what the real one turns down.
import "fake-indexeddb/auto";
import { merge } from "platform/sync/merge.ts";
import type { Entity, Op, Rejection, Scope, SyncRequest, SyncResponse } from "platform/sync/protocol.ts";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { Syncer, type Transport } from "platform/sync/syncer.ts";
import { data } from "../src/data.ts";

const { schema } = data;
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const STAMP = /^[0-9a-f]{16}-[0-9a-z]{8}$/;

/** Whether the server's schema takes an edit: internal/platform/store/sync.go and schema.go. */
function fits(op: Op): boolean {
  const fields = schema.defaults[op.type];
  if (!fields || !ID.test(op.id) || !STAMP.test(op.stamp) || (op.type === "economy") !== (op.id === op.scope) || Object.keys(op.fields).length === 0) return false;
  return Object.entries(op.fields).every(([name, value]) => {
    if (name === "deleted") return typeof value === "boolean";
    if (!(name in fields)) return false;
    const usual = fields[name];
    if (typeof usual === "string") return typeof value === "string" && value.length <= (schema.maxLength[op.type]?.[name] ?? 500);
    if (typeof usual === "boolean") return typeof value === "boolean";
    // A number or a reference to another row, or nothing.
    return value === null || (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && ID.test(value));
  });
}

/** Everyone who syncs with it is an owner of everything. */
export class FakeServer implements Transport {
  entities = new Map<string, Entity & { seq: number }>();
  scopes = new Map<string, Scope>();
  seq = 0;
  requests: SyncRequest[] = [];
  rejected: { op: Op; why: Rejection }[] = [];
  now = () => Date.now();

  async sync(request: SyncRequest): Promise<SyncResponse> {
    const req = structuredClone(request);
    this.requests.push(req);
    const results = req.ops.map((op): Rejection => {
      const why = this.apply(op);
      if (why !== "") this.rejected.push({ op, why });
      return why;
    });
    const scopes = [...this.scopes.values()].map((s) => ({ ...s, cursor: this.seq, reset: !req.cursors[s.id] }));
    const changes = [...this.entities.values()].filter((e) => this.scopes.has(e.scope) && e.seq > (req.cursors[e.scope] ?? 0)).map(({ seq: _, ...e }) => e);
    return structuredClone({ results, scopes, changes, more: false, now: this.now() });
  }

  private apply(op: Op): Rejection {
    if (!fits(op)) return "invalid";
    const known = this.entities.get(op.id);
    if (op.create && !known && !this.scopes.has(op.scope)) this.scopes.set(op.scope, { id: op.scope, type: op.type, role: "owner", members: 1, households: [], cursor: 0 });
    if (!this.scopes.has(op.scope)) return "forbidden";
    if (known && (known.type !== op.type || known.scope !== op.scope)) return "conflict";
    const e = known ?? { id: op.id, type: op.type, scope: op.scope, fields: {}, stamps: {}, seq: 0 };
    const before = JSON.stringify([e.fields, e.stamps]);
    merge(schema, e, op);
    if (!known || JSON.stringify([e.fields, e.stamps]) !== before) e.seq = ++this.seq;
    this.entities.set(op.id, e);
    return "";
  }

  /** What it has of an entity. */
  fields(id: string): Record<string, unknown> | undefined {
    return this.entities.get(id)?.fields;
  }
}

let users = 0;

/** A device of its own, which syncs with the server when asked to. */
export async function device(server: FakeServer) {
  const user = `user-${++users}`;
  const storage = await Storage.open(data, user);
  const store = await Store.open(user, storage);
  const syncer = new Syncer(store, server);
  return {
    store,
    /** Waits until the edits are stored, then exchanges everything. */
    async sync() {
      await store.reload();
      await syncer.request();
    },
  };
}
