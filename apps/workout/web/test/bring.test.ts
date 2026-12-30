import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { Syncer } from "platform/sync/syncer.ts";
// @ts-expect-error the old app is JavaScript
import { createAccounts } from "./old/accounts.js";
// @ts-expect-error the old app is JavaScript
import { idbAdapter } from "./old/idb.js";
// @ts-expect-error the old app is JavaScript
import { createStore } from "./old/store.js";
import { data } from "../src/data.ts";
import { adopt } from "../src/log/records.ts";
import { Log } from "../src/log/log.ts";
import { bringOver, fillFrom, readBefore, userBefore } from "../src/sync/before.ts";
import { adoptLocal, LOCAL } from "platform/sync/local.ts";
import { FakeServer } from "./server.ts";

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  const items: Record<string, string> = {};
  // Object.keys lists what's in it, as in a browser.
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: items });
  const method = (name: string, value: unknown) => Object.defineProperty(items, name, { value });
  method("getItem", (key: string) => items[key] ?? null);
  method("setItem", (key: string, value: string) => void (items[key] = value));
});

/** The old app's store, for what it has open. */
async function oldApp() {
  const accounts = createAccounts(localStorage);
  const store = createStore(idbAdapter(accounts.db));
  await store.load();
  return { accounts, store };
}

/** Logs a workout in the old app. */
function workout(store: { put: (type: string, fields: object) => { id: string } }, weight: number): string {
  const { id } = store.put("session", { startedAt: 1000, endedAt: 2000 });
  store.put("set", { sessionId: id, exerciseId: "ex-squat", weight, reps: 5, warmup: false, at: 1500 });
  return id;
}

/** Starts the new app, as openSession does. */
async function start(owner: string, server = new FakeServer()) {
  const storage = await Storage.open(data, owner);
  if (owner !== LOCAL) await adoptLocal(data, storage, adopt(owner));
  const before = await readBefore(owner);
  await fillFrom(before, owner);
  const store = await Store.open(owner, storage);
  const log = new Log(store);
  const brought = await bringOver(before, log, () => store.saved());
  return { log, store, brought, sync: () => new Syncer(store, server).request(), close: () => storage.close() };
}

const weights = (log: Log) => log.all("set").map((s) => s.weight).sort();

test("nothing comes from nothing, and no old database is made", async () => {
  assert.equal(userBefore(), undefined);
  const { brought, log } = await start(LOCAL);
  assert.equal(brought, undefined);
  assert.deepEqual(log.all("session"), []);
  assert.deepEqual((await indexedDB.databases()).map((d) => d.name), ["workout2-local"]);
});

test("a synced log is there without a connection, and what was unsent gets sent", async () => {
  const old = await oldApp();
  workout(old.store, 50);
  old.store.markSynced(old.store.pending());
  old.accounts.set({ scope: "s", account: "kim", cursor: 7 });
  const late = workout(old.store, 60);
  await old.store.saved();
  const { at, updatedAt } = old.store.dump().find((r: { sessionId?: string }) => r.sessionId === late);

  assert.deepEqual(userBefore(), { id: "kim", name: "", email: "" });
  assert.equal(userBefore(), undefined, "only the first time");
  const server = new FakeServer();
  const app = await start("kim", server);
  assert.deepEqual(weights(app.log), [50, 60]);
  assert.deepEqual([app.brought?.workouts, app.brought?.others], [1, 0]);
  const sent = app.store.pending();
  assert.equal(sent.length, 3, "the log itself, the workout and the set");
  await app.sync();
  // This server had nothing, so what was synced before isn't there. Real ones have it.
  assert.deepEqual(weights(app.log), [60]);
  const set = app.log.export().find((r) => r.type === "set")!;
  assert.deepEqual([set["at"], set.updatedAt], [at, updatedAt]);
  app.close();

  // It's told until they've read it, as the app may be closed before.
  const unread = await start("kim", server);
  assert.deepEqual([unread.brought?.workouts, unread.brought?.others], [1, 0]);
  unread.brought!.told();
  unread.close();

  // Once is enough then, but an old page may still be open and go on.
  assert.equal((await start("kim", server)).brought, undefined);
  await new Promise((ok) => setTimeout(ok, 2));
  workout(old.store, 70);
  await old.store.saved();
  const again = await start("kim", server);
  assert.equal(again.brought?.workouts, 1);
  assert.deepEqual(weights(again.log), [60, 70]);
});

test("what was deleted in the old app stays deleted", async () => {
  const old = await oldApp();
  const id = workout(old.store, 50);
  old.store.markSynced(old.store.pending());
  old.accounts.set({ scope: "s", account: "kim", cursor: 7 });
  old.store.remove(id);
  await old.store.saved();
  const { log } = await start("kim");
  assert.deepEqual(log.all("session"), []);
  assert.equal(log.all("set").length, 1);
});

test("a log without an account goes along to the first who signs in, and to nobody else", async () => {
  const old = await oldApp();
  workout(old.store, 50);
  await old.store.saved();
  assert.equal(userBefore(), undefined);
  const local = await start(LOCAL);
  assert.equal(local.brought?.workouts, 1);
  assert.deepEqual(weights(local.log), [50]);
  local.close();
  const kim = await start("kim");
  assert.equal(kim.brought, undefined);
  assert.deepEqual(weights(kim.log), [50]);
  assert.deepEqual((await start("robin")).log.all("set"), []);
  assert.deepEqual((await start(LOCAL)).log.all("set"), []);
});

test("another account's unsent workouts wait for them", async () => {
  const first = await oldApp();
  first.accounts.set({ scope: "s", account: "kim", cursor: 1 });
  workout(first.store, 50);
  await first.store.saved();
  first.accounts.switchTo({ scope: "t", account: "robin" });
  const second = await oldApp();
  workout(second.store, 60);
  await second.store.saved();

  assert.equal(userBefore()?.id, "robin");
  const robin = await start("robin");
  assert.deepEqual(weights(robin.log), [60]);
  assert.equal(robin.brought?.waiting, 2);
  robin.brought!.told();
  robin.close();
  assert.equal((await start("robin")).brought, undefined, "it's said once");
  const kim = await start("kim");
  assert.deepEqual(weights(kim.log), [50]);
  assert.equal(kim.brought?.waiting, 0);
});

test("what can't be read is offered as a file until they've heard of it", async () => {
  const old = await oldApp();
  workout(old.store, 50);
  old.store.put("mystery", { id: "x", what: 1 });
  await old.store.saved();
  const app = await start(LOCAL);
  assert.deepEqual(weights(app.log), [50]);
  assert.equal(app.brought?.unreadable.length, 3);
  assert.ok(app.brought!.unreadable.every((r) => !("dirty" in r)));
  app.close();
  const again = await start(LOCAL);
  assert.equal(again.brought?.unreadable.length, 3);
  assert.equal(again.brought?.workouts, 1, "not heard of yet either");
  again.brought!.told();
  again.close();
  assert.equal((await start(LOCAL)).brought, undefined);
});

test("a database that nobody can say whose it is isn't given to anyone, but offered", async () => {
  const old = await oldApp();
  workout(old.store, 50);
  old.accounts.set({ scope: "s", cursor: 1 }); // from before accounts were remembered
  await old.store.saved();
  const app = await start("kim");
  assert.deepEqual(app.log.all("set"), []);
  assert.equal(app.brought?.unreadable.length, 2);
  app.brought!.told();
  app.close();
  assert.equal((await start("kim")).brought, undefined);
});

test("a database that can't be opened is tried again", async () => {
  const req = indexedDB.open("workout", 2); // as no version of the app would
  await new Promise((ok) => (req.onsuccess = ok));
  req.result.close();
  const app = await start(LOCAL);
  assert.equal(app.brought?.broken, true);
  app.brought!.told();
  app.close();
  assert.equal((await start(LOCAL)).brought?.broken, true);
});
