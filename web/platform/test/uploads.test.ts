import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../sync/syncer.ts";
import { UploadStorage } from "../uploads/storage.ts";
import { Uploads, type UploadTransport } from "../uploads/uploads.ts";

class FakeServer implements UploadTransport {
  online = true;
  files = new Map<string, Blob>();
  /** What it refuses for good, as when a file is too large. */
  refuses = false;
  requests: string[] = [];

  private request(what: string): void {
    if (!this.online) throw new TypeError("offline");
    this.requests.push(what);
  }
  async getUpload(id: string) {
    this.request(`get ${id}`);
    const file = this.files.get(id);
    if (!file) throw new HttpError(404, "not found");
    return file;
  }
  async putUpload(id: string, file: Blob) {
    this.request(`put ${id}`);
    if (this.refuses) throw new HttpError(413, "too large");
    this.files.set(id, file);
  }
}

const pdf = (text: string) => new Blob([text], { type: "application/pdf" });
let devices = 0;

async function device(server: FakeServer) {
  const storage = new UploadStorage(await UploadStorage.openDatabase(`uploads-test-${++devices}`));
  const used = new Set<string>();
  const drafts: string[] = [];
  const open = () => new Uploads(storage, server, { used: () => used, drafts: () => drafts });
  return { storage, used, drafts, open, uploads: open() };
}

test("a file added offline is there at once, and is sent later", async () => {
  const server = new FakeServer();
  server.online = false;
  const { uploads, used } = await device(server);
  const id = await uploads.add(pdf("manual"));
  used.add(id);
  await uploads.sync();
  assert.equal(uploads.waiting, 1);
  assert.match((await uploads.url(id))!, /^blob:/);
  assert.equal(await (await uploads.read(id))!.text(), "manual");
  assert.equal((await uploads.read(id))!.type, "application/pdf");

  server.online = true;
  await uploads.sync();
  assert.equal(await server.files.get(id)!.text(), "manual");
  assert.equal(uploads.waiting, 0);
  // Once is enough.
  await uploads.sync();
  assert.deepEqual(server.requests, [`put ${id}`]);
});

test("a device knows what it lacks and what it has to send without asking the server", async () => {
  const server = new FakeServer();
  server.online = false;
  const { uploads, used, open } = await device(server);
  used.add(await uploads.add(pdf("manual")));
  used.add("of-someone-else");
  const again = open();
  assert.deepEqual([again.waiting, again.missing], [0, 0]);
  let told = 0;
  again.subscribe(() => told++);
  await again.check();
  assert.deepEqual([again.waiting, again.missing], [1, 1]);
  assert.ok(told > 0);
  assert.deepEqual(server.requests, []);
});

test("every file that's in use is fetched ahead of time, and the device says how many are missing", async () => {
  const server = new FakeServer();
  server.files.set("manual", pdf("manual"));
  server.files.set("receipt", pdf("receipt"));
  const { uploads, used } = await device(server);
  for (const id of ["manual", "receipt", "late"]) used.add(id);
  server.online = false;
  await uploads.sync();
  assert.equal(uploads.missing, 3);
  assert.equal(await uploads.url("manual"), undefined);

  server.online = true;
  let told = 0;
  uploads.subscribe(() => told++);
  await uploads.sync();
  assert.equal(uploads.missing, 1); // the device that has the last one hasn't sent it yet
  assert.ok(told >= 2);
  server.online = false;
  assert.equal(await (await uploads.read("receipt"))!.text(), "receipt");
  assert.equal(await uploads.read("late"), undefined);

  server.online = true;
  server.files.set("late", pdf("late"));
  await uploads.sync();
  assert.equal(uploads.missing, 0);
  assert.match((await uploads.url("late"))!, /^blob:/);
});

test("a file that the server refuses for good isn't sent again and again", async () => {
  const server = new FakeServer();
  server.refuses = true;
  const { uploads, used } = await device(server);
  used.add(await uploads.add(pdf("huge")));
  await uploads.sync();
  await uploads.sync();
  assert.equal(server.requests.length, 1);
  assert.equal(uploads.waiting, 0);
});

test("unused files leave the device after a while, but not what's being written", async () => {
  const server = new FakeServer();
  const { uploads, storage, used, drafts } = await device(server);
  const old = { type: "application/pdf", data: new ArrayBuffer(1), addedAt: Date.now() - 2 * 24 * 60 * 60 * 1000 };
  await storage.put({ ...old, id: "used", waiting: 0 });
  await storage.put({ ...old, id: "unused", waiting: 0 });
  await storage.put({ ...old, id: "recent", waiting: 0, addedAt: Date.now() });
  await storage.put({ ...old, id: "being written", waiting: 0 });
  used.add("used");
  drafts.push("being written");
  await uploads.sync();
  assert.deepEqual((await storage.ids()).sort(), ["being written", "recent", "used"]);
});

test("files from a saved file are added all or none, and sent", async () => {
  const server = new FakeServer();
  const { uploads, storage, used } = await device(server);
  const broken = { arrayBuffer: () => Promise.reject(new Error("no room")), type: "application/pdf" } as unknown as Blob;
  await assert.rejects(uploads.restore([{ id: "a", data: pdf("a") }, { id: "b", data: broken }]));
  assert.deepEqual(await storage.ids(), []);

  await uploads.restore([{ id: "a", data: pdf("a") }, { id: "b", data: pdf("b") }]);
  used.add("a").add("b");
  await uploads.sync();
  assert.deepEqual([...server.files.keys()].sort(), ["a", "b"]);
});
