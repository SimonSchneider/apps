import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { data } from "../src/data.ts";
import { adopt } from "../src/log/records.ts";
import { Log } from "../src/log/log.ts";
import { adoptLocal, LOCAL } from "platform/sync/local.ts";
import { device, FakeServer, newUser } from "./server.ts";

test("what's logged offline reaches the other devices", async () => {
  const server = new FakeServer();
  const user = newUser();
  const phone = await device(server, user);
  phone.log.putAll([{ type: "exercise", id: "ex-squat", name: "Squat" }]);
  const session = phone.log.put("session", { startedAt: 1000, endedAt: null, plan: ["ex-squat"], routineId: "gone" });
  const set = phone.log.put("set", { sessionId: session, exerciseId: "ex-squat", weight: 100, reps: 5, warmup: false, at: 2000 });
  const want = { id: set, sessionId: session, exerciseId: "ex-squat", weight: 100, reps: 5, warmup: false, at: 2000 };
  assert.deepEqual(phone.log.all("set"), [want]);
  await phone.sync();
  assert.deepEqual(phone.rejections, []);

  const laptop = await device(server, user);
  await laptop.sync();
  assert.deepEqual(laptop.log.get("set", set), want);
  assert.deepEqual(laptop.log.get("session", session), { id: session, startedAt: 1000, endedAt: null, plan: ["ex-squat"], routineId: "gone" });
  assert.equal(laptop.log.get("exercise", "ex-squat")?.name, "Squat");

  // Two people don't get in each other's way, and only what differs is sent.
  laptop.log.put("set", { ...want, weight: 105 });
  phone.log.put("set", { ...want, reps: 4 });
  await laptop.store.saved();
  assert.deepEqual(laptop.store.pending().map((op) => op.fields), [{ weight: 105 }]);
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  assert.deepEqual(phone.log.get("set", set), { ...want, weight: 105, reps: 4 });
  phone.log.put("set", want); // which is what it was, and not what it is
  phone.log.put("set", want);
  assert.equal(phone.store.unsyncedCount, 1);
});

test("deleting can be undone, and leaves nothing of what was there", async () => {
  const { log } = await device(new FakeServer());
  const id = log.put("session", { startedAt: 1, endedAt: 2, plan: ["a"] });
  const before = log.get("session", id)!;
  log.remove([id, "never-there"]);
  assert.equal(log.get("session", id), undefined);
  assert.deepEqual(log.all("session"), []);
  log.putAll([{ type: "session", ...before }]);
  assert.deepEqual(log.get("session", id), before);
  log.remove([id]);
  log.put("session", { id, startedAt: 5 });
  assert.deepEqual(log.get("session", id), { id, startedAt: 5, endedAt: null });
});

test("an exercise that was deleted elsewhere can be added again", async () => {
  const server = new FakeServer();
  const user = newUser();
  const phone = await device(server, user);
  phone.log.put("exercise", { id: "ex-dip", name: "Dip" });
  phone.log.remove(["ex-dip"]);
  await phone.sync();
  const laptop = await device(server, user);
  await laptop.sync();
  laptop.log.put("exercise", { id: "ex-dip", name: "Dip" });
  await laptop.sync();
  assert.equal(laptop.log.get("exercise", "ex-dip")?.name, "Dip");
});

const T = 1766900000000;
const file = [
  { id: "ex-squat", type: "exercise", updatedAt: T, deleted: false, name: "Squat" },
  { id: "ex-dip", type: "exercise", updatedAt: T, deleted: true, name: "Dip" },
  { id: "11111111-2222-4333-8444-555555555555", type: "session", updatedAt: T + 0.5, deleted: false, startedAt: T, endedAt: T + 1 },
  ...Array.from({ length: 450 }, (_, i) => ({ id: `set-${i}`, type: "set", updatedAt: T, deleted: false, sessionId: "11111111-2222-4333-8444-555555555555", exerciseId: "ex-squat", weight: i, reps: 5, warmup: false, at: T + i })),
];

test("a file can be imported, and importing it again changes nothing", async () => {
  const server = new FakeServer();
  const user = newUser();
  const phone = await device(server, user);
  assert.deepEqual(phone.log.import([...file, { id: "x", type: "later" }, null]), { changed: 452, unreadable: 2 });
  assert.equal(phone.log.all("set").length, 450);
  assert.equal(phone.log.all("exercise").length, 1);
  assert.deepEqual(phone.log.import(file), { changed: 0, unreadable: 0 });
  await phone.sync(); // in batches
  assert.deepEqual(phone.rejections, []);
  assert.equal(phone.store.unsyncedCount, 0);
  assert.deepEqual(phone.log.import(file), { changed: 0, unreadable: 0 });

  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  assert.deepEqual(phone.log.export().sort(byId), file.map((r) => ({ ...r, updatedAt: Math.floor(r.updatedAt) })).sort(byId));

  // Its export makes the same log elsewhere.
  const other = await device(new FakeServer());
  other.log.import(phone.log.export());
  assert.deepEqual(other.log.export().sort(byId), phone.log.export().sort(byId));
});

test("importing keeps what's newer here, deletes on a tie, and never comes from the future", async () => {
  const { log } = await device(new FakeServer());
  log.put("exercise", { id: "ex-squat", name: "Back squat" });
  log.import(file);
  assert.equal(log.get("exercise", "ex-squat")?.name, "Back squat");

  const tie = { id: "ex-row", type: "exercise", updatedAt: T, name: "Row" };
  assert.equal(log.import([tie, { ...tie, deleted: true }, tie]).changed, 2);
  assert.equal(log.get("exercise", "ex-row"), undefined);

  log.import([{ ...tie, id: "ex-curl", updatedAt: Date.now() * 2 }]);
  log.put("exercise", { id: "ex-curl", name: "Curl" });
  assert.equal(log.get("exercise", "ex-curl")?.name, "Curl");
});

test("a deleted thing in an old file doesn't come back on a new device", async () => {
  const server = new FakeServer();
  const user = newUser();
  const phone = await device(server, user);
  phone.log.import(file);
  phone.log.remove(["ex-squat"]);
  await phone.sync();
  const laptop = await device(server, user);
  await laptop.sync();
  laptop.log.import(file); // it was never told of the deletion
  await laptop.sync();
  assert.equal(laptop.log.get("exercise", "ex-squat"), undefined);
});

test("what's logged without an account moves to that of whoever signs in", async () => {
  const local = await Store.open(LOCAL, await Storage.open(data, LOCAL));
  const log = new Log(local);
  log.import(file);
  const session = log.put("session", { startedAt: T + 5, endedAt: null });
  log.put("session", { id: session, endedAt: T + 6 });
  await local.saved();

  const server = new FakeServer();
  const user = newUser();
  const other = await device(server, user);
  other.log.put("exercise", { id: "ex-press", name: "Press" });
  await other.sync();

  const storage = await Storage.open(data, user);
  await adoptLocal(data, storage, adopt(user));
  storage.close();
  const phone = await device(server, user, data.name);
  await phone.sync();
  assert.deepEqual(phone.rejections, []);
  assert.equal(server.scopes.size, 1);
  assert.equal(phone.log.get("session", session)?.endedAt, T + 6);
  assert.equal(phone.log.all("set").length, 450);
  assert.equal(phone.log.all("exercise").length, 2);
  await other.sync();
  assert.deepEqual(other.log.get("session", session), phone.log.get("session", session));
  assert.deepEqual((await (await Storage.open(data, LOCAL)).load())!.outbox, []);
});
