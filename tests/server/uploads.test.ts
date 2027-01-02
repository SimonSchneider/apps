import assert from "node:assert/strict";
import { test } from "node:test";
import { edit, newId, Server, type Device } from "./server.ts";

const server = await Server.start();

const png = (text: string) => new Uint8Array([0x89, ...Buffer.from("PNG\r\n\x1a\n", "latin1"), ...Buffer.from(text)]);
const pdf = (text: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${text}`));

const put = (who: Device, id: string, data: Uint8Array) => who.browser.request("PUT", `/api/uploads/${id}`, { body: data });
const get = (who: Device, id: string) => who.browser.request("GET", `/api/uploads/${id}`);

/** Adds a file, and an item that has it. */
async function withPicture(who: Device, list: string, data: Uint8Array): Promise<string> {
  const id = newId("picture");
  assert.equal((await put(who, id, data)).status, 204);
  await who.push(edit("listItem", list, newId("item"), { name: "Milk", picture: id }));
  return id;
}

test("a file is for who added it, and for those who see what has it", async () => {
  const [anna, bert, cleo] = await server.people("anna", "bert", "cleo");
  const list = await anna.start("list", "Food");
  const id = newId("picture");
  assert.equal((await put(anna, id, png("milk"))).status, 204);

  // Before anything has it, only she knows of it.
  const res = await get(anna, id);
  assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("Content-Length"), res.headers.get("Cache-Control")], [200, "image/png", "12", "no-store"]);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png("milk"));
  assert.equal((await get(bert, id)).status, 404);

  await anna.push(edit("listItem", list, newId("item"), { name: "Milk", picture: id }));
  await anna.join(bert, list, "viewer");
  assert.deepEqual(new Uint8Array(await (await get(bert, id)).arrayBuffer()), png("milk"));
  assert.equal((await get(cleo, id)).status, 404);
  assert.equal((await server.browser().request("GET", `/api/uploads/${id}`)).status, 401);

  // Once he can't see the list any more, he can't get its files either.
  await anna.remove(list, bert);
  assert.equal((await get(bert, id)).status, 404);
});

test("a file never changes, and a PDF is one too", async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const id = await withPicture(anna, list, pdf("manual"));
  assert.equal((await put(anna, id, png("something else"))).status, 204);
  const res = await get(anna, id);
  assert.equal(res.headers.get("Content-Type"), "application/pdf");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), pdf("manual"));
});

test("what the app doesn't keep is refused", async () => {
  const [anna] = await server.people("anna");
  const refused = async (id: string, data: Uint8Array, status: number) => assert.equal((await put(anna, id, data)).status, status, id);
  await refused(newId("script"), new Uint8Array(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")), 415);
  await refused(newId("page"), new Uint8Array(Buffer.from("<!doctype html><script>alert(1)</script>")), 415);
  await refused(newId("empty"), new Uint8Array(), 415);
  await refused("short", png("x"), 400);
  await refused("..%2F..%2Fetc%2Fpasswd", png("x"), 400);
  const large = newId("large");
  const res = await put(anna, large, png("x".repeat(1 << 20))).catch(() => undefined); // it may hang up
  assert.ok(!res || res.status === 413, `${res?.status}`);
  assert.equal((await get(anna, large)).status, 404);
  assert.equal((await server.browser().request("PUT", `/api/uploads/${newId("nobody")}`, { body: png("x") })).status, 401);
});

test("whoever has a file of someone else is told when it arrives", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  await anna.join(bert, list, "editor");
  // The item comes first, as when the device that has the picture is slow to send it.
  const id = newId("picture");
  await anna.push(edit("listItem", list, newId("item"), { name: "Milk", picture: id }));
  await bert.sync();
  assert.equal((await get(bert, id)).status, 404);
  const updates = await bert.listen();
  assert.equal((await put(anna, id, png("milk"))).status, 204);
  await updates.wants("the file that arrived");
  assert.equal((await get(bert, id)).status, 200);
});

test("a backup lists the files of what its maker sees, and gets each with the token", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  const milk = await withPicture(anna, list, png("milk"));
  const loose = newId("picture");
  assert.equal((await put(anna, loose, png("nothing has it"))).status, 204);
  const secret = await withPicture(bert, await bert.start("list", "Secret"), png("secret"));

  const { token } = await anna.browser.call<{ token: string }>("POST", "/api/backup/tokens", 201);
  const headers = { Authorization: `Bearer ${token}` };
  const backup = (await (await server.browser().request("GET", "/api/backup", { headers })).json()) as { uploads: unknown };
  assert.deepEqual(backup.uploads, [{ id: milk, type: "image/png", size: 12 }]);
  const file = await server.browser().request("GET", `/api/backup/uploads/${milk}`, { headers });
  assert.deepEqual([file.status, file.headers.get("Content-Type")], [200, "image/png"]);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png("milk"));
  assert.equal((await server.browser().request("GET", `/api/backup/uploads/${secret}`, { headers })).status, 404);
  assert.equal((await server.browser().request("GET", `/api/backup/uploads/${milk}`)).status, 401);
  assert.equal((await server.browser().request("GET", `/api/uploads/${milk}`, { headers })).status, 401);
});

test("files outlive a restart, and go a month after the last thing that had them", async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const kept = await withPicture(anna, list, png("kept"));
  const item = newId("item");
  const dropped = newId("picture");
  assert.equal((await put(anna, dropped, png("dropped"))).status, 204);
  await anna.push(edit("listItem", list, item, { name: "Eggs", picture: dropped }));
  const tidy = () => server.browser().call("POST", "/test/tidy", 204);

  await server.stop();
  await server.run();
  assert.deepEqual(new Uint8Array(await (await get(anna, kept)).arrayBuffer()), png("kept"));

  // Deleting the item can be undone for a while, and the file comes back with it.
  await anna.push(edit("listItem", list, item, { deleted: true }));
  await tidy();
  await server.ahead(29 * 24 * 60 * 60);
  await tidy();
  assert.equal((await get(anna, dropped)).status, 200);
  await anna.push(edit("listItem", list, item, { deleted: false }));
  await tidy();
  await server.ahead(60 * 24 * 60 * 60);
  await tidy();
  assert.equal((await get(anna, dropped)).status, 200);

  // Deleted for good, it goes, as do the files of a list that's deleted. What's in use stays.
  const other = await anna.start("list", "Old");
  const old = await withPicture(anna, other, png("old"));
  await anna.push(edit("list", other, other, { deleted: true }));
  await anna.push(edit("listItem", list, item, { deleted: true }));
  await tidy();
  await server.ahead(91 * 24 * 60 * 60);
  await tidy();
  assert.equal((await get(anna, dropped)).status, 404);
  assert.equal((await get(anna, old)).status, 404);
  assert.equal((await get(anna, kept)).status, 200);
  // It can be added again then, as from a saved file.
  assert.equal((await put(anna, dropped, png("dropped"))).status, 204);
  assert.equal((await get(anna, dropped)).status, 200);
  await server.ahead(0);
});
