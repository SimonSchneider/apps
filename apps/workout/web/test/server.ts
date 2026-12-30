import { merge } from "platform/sync/merge.ts";
import type { Entity, Rejection, Scope, SyncRequest, SyncResponse } from "platform/sync/protocol.ts";
import { Store } from "platform/sync/store.ts";
import { Storage } from "platform/sync/storage.ts";
import { Syncer, type Transport } from "platform/sync/syncer.ts";
import { data } from "../src/data.ts";
import { Log } from "../src/log/log.ts";
import * as schema from "../src/schema.gen.ts";

/** The server's part of the protocol for one user, much simplified. */
export class FakeServer implements Transport {
  entities = new Map<string, Entity & { seq: number }>();
  scopes = new Map<string, Scope>();
  seq = 0;

  async sync(request: SyncRequest): Promise<SyncResponse> {
    const req = structuredClone(request);
    const results = req.ops.map((op): Rejection => {
      if (op.create && !this.scopes.has(op.scope)) this.scopes.set(op.scope, { id: op.scope, type: op.type, role: "owner", members: 1, households: [], cursor: 0 });
      if (!this.scopes.has(op.scope)) return "forbidden";
      const e = this.entities.get(op.id) ?? { id: op.id, type: op.type, scope: op.scope, fields: {}, stamps: {}, seq: 0 };
      merge(schema, e, op);
      e.seq = ++this.seq;
      this.entities.set(op.id, e);
      return "";
    });
    const scopes = [...this.scopes.values()].map((s) => ({ ...s, cursor: this.seq, reset: !req.cursors[s.id] }));
    // A device that starts isn't told of what was deleted.
    const changes = [...this.entities.values()]
      .filter((e) => (req.cursors[e.scope] ? e.seq > req.cursors[e.scope]! : e.fields["deleted"] !== true))
      .map(({ seq: _, ...e }) => e);
    return structuredClone({ results, scopes, changes, more: false, now: Date.now() });
  }
}

let users = 0;

export const newUser = () => `user${++users}`;

/** One of a user's devices, or the same one after it was started again if it has the same name. */
export async function device(server: FakeServer, user = newUser(), name: string = crypto.randomUUID()) {
  const storage = await Storage.open({ ...data, name }, user);
  const store = await Store.open(user, storage);
  const syncer = new Syncer(store, server);
  const rejections: Rejection[] = [];
  syncer.onRejected = (r) => rejections.push(...r);
  return {
    storage,
    store,
    log: new Log(store),
    rejections,
    async sync() {
      await store.saved();
      await syncer.request();
    },
  };
}
