import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY } from "../../../../server/store.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";
import type { backup } from "../backup.ts";

const jpeg = new Uint8Array(Buffer.from("\xff\xd8\xff\xe0 a stew", "latin1"));
const png = new Uint8Array(Buffer.from("\x89PNG\r\n\x1a\n and so on", "latin1"));

test("pictures from stores are allowed", async () => {
  const res = await new Person(app, start(app)).request("GET", "/");
  assert.match(res.headers.get("Content-Security-Policy")!, /^default-src 'self'; img-src 'self' data: blob: https:\/\//);
});

test("settings are checked, and offers can be off", async () => {
  assert.throws(() => start(app, { OFFERS: "maybe" }), /BUTTERBEAN_OFFERS/);
  const server = start(app, { OFFERS: "off", PRIMAT_KEY: "key" });
  assert.equal(await server.work!.step(), DAY);
  const anna = new Person(app, server, "Anna");
  await anna.call("GET", "/api/chains/coop/branches", 404);
  await anna.call("GET", "/api/prices?name=ost", 404);
});

test("stores and prices are there for those who are signed in", async () => {
  const server = start(app, { PRIMAT_KEY: "key" });
  let asked = 0;
  server.wake = () => void asked++;
  const anna = new Person(app, server, "Anna");
  assert.deepEqual(await anna.call("GET", "/api/chains/ica/branches", 200), []);
  assert.deepEqual(await anna.call("GET", "/api/prices?name=ost&name=sm%C3%B6r", 200), {});
  assert.equal(asked, 2);
  await anna.call("GET", "/api/chains/nope/branches", 404);
  await anna.call("GET", "/api/chains/coop/branches/stora-coop%2Fboden/offers", 404);
  await anna.call("GET", `/api/prices?${"name=ost&".repeat(101)}`, 400);
  await new Person(app, server).call("GET", "/api/chains/ica/branches", 401);
});

test("imports are for those who are signed in, and say what's wrong", async () => {
  const server = start(app, {}, { fetchPublic: async () => Promise.reject(new Error("not a public address")) });
  const body = { url: "http://10.0.0.1/x" };
  const anna = new Person(app, server, "Anna");
  for (const path of ["/api/import", "/api/import/photo"]) {
    await new Person(app, server).call("POST", path, 401, body);
    assert.deepEqual(await anna.call("POST", path, 422, body), { error: "Couldn’t open that page. Check the address, or try again later." });
  }
});

test("photos", async () => {
  const server = start(app);
  const [anna, nobody] = [new Person(app, server, "Anna"), new Person(app, server)];
  const put = async (who: Person, id: string, data: BodyInit) => (await who.request("PUT", `/api/photos/${id}`, data)).status;
  assert.equal(await put(nobody, "photo-0001", png), 401);
  assert.equal(await put(anna, "photo-0001", png), 204);
  assert.equal(await put(anna, "photo-0001", jpeg), 204); // a photo never changes
  assert.equal(await put(anna, "photo-0002", "<svg onload=alert(1)>"), 400);
  assert.equal(await put(anna, "photo-0002", new Blob([png, new Uint8Array(3 << 20)])), 400);
  assert.equal(await put(anna, "..%2Fx", png), 400);
  const res = await anna.request("GET", "/api/photos/photo-0001");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png);
  assert.deepEqual(["Content-Type", "X-Content-Type-Options"].map((h) => res.headers.get(h)), ["image/png", "nosniff"]);
  assert.equal((await nobody.request("GET", "/api/photos/photo-0001")).status, 401);
  assert.equal((await anna.request("GET", "/api/photos/photo-0002")).status, 404);
});

test("photos that no recipe has are deleted after a while", async () => {
  const server = start(app);
  const anna = new Person(app, server, "Anna");
  let now = Date.now();
  server.store.now = () => now;
  const told: string[][] = [];
  server.notify = (users) => void told.push(users);
  const use = (recipe: string, photo: string | null) => anna.sync(anna.write("recipe", "book-0001", recipe, { photo }));
  await anna.sync(anna.write("book", "book-0001", "book-0001", { name: "Weekdays" }));
  await use("recipe-01", "photo-used");
  const has = (id: string) => server.store.db.all("SELECT 1 FROM photos WHERE id = ?", id).length === 1;
  const tidy = (days: number) => {
    now += days * DAY;
    server.work!.tidy!();
  };
  for (const id of ["photo-used", "photo-spare"]) await anna.request("PUT", `/api/photos/${id}`, png);
  assert.deepEqual(told, [[anna.id], []]);

  tidy(0);
  tidy(29);
  assert.ok(has("photo-spare"));
  // Used again just in time, so the clock starts over.
  await use("recipe-02", "photo-spare");
  tidy(1);
  await use("recipe-02", null);
  tidy(1);
  tidy(29);
  assert.ok(has("photo-spare"));
  tidy(2);
  assert.deepEqual([has("photo-spare"), has("photo-used")], [false, true]);
});

test("a backup has what the user sees", async () => {
  const server = start(app);
  const [anna, bert] = [new Person(app, server, "Anna"), new Person(app, server, "Bert")];
  const add = (type: string, id: string, fields: Parameters<Person["write"]>[3]) => anna.write(type, "annas-book", id, fields);
  await anna.sync(
    add("book", "annas-book", { name: "Weekdays" }),
    anna.write("tastes", "annas-tastes", "annas-tastes", { name: "Only me" }),
    add("recipe", "recipe-stew", { title: "Stew", photo: "photo-of-stew", notes: "", servings: 4 }),
    add("recipe", "recipe-soup", { title: "Soup", photo: "photo-is-lost" }),
    add("recipe", "recipe-gone", { title: "Gone", deleted: true }),
    add("swipe", "swipe-by-anna", { user: anna.id, yes: 1 }),
    add("swipe", "swipe-by-bert", { user: bert.id, yes: 1 }),
  );
  await bert.sync(bert.write("list", "berts-list", "berts-list", { name: "Bert's" }));
  for (const id of ["photo-of-stew", "photo-unused"]) await anna.request("PUT", `/api/photos/${id}`, jpeg);

  const got = await anna.backup<ReturnType<typeof backup>>();
  assert.equal(got.user, anna.id);
  assert.deepEqual(got.entities.map((e) => e.id).sort(), ["annas-book", "recipe-soup", "recipe-stew", "swipe-by-anna"]);
  assert.deepEqual(got.entities.find((e) => e.id === "recipe-stew")!.fields, { title: "Stew", photo: "photo-of-stew", servings: 4 });
  assert.deepEqual(got.photos, [{ id: "photo-of-stew", type: "image/jpeg", size: jpeg.length }]);
  assert.equal(await anna.backup("/api/backup/photos/photo-of-stew"), new TextDecoder().decode(jpeg));
  assert.equal((await anna.request("GET", "/api/backup/photos/photo-of-stew")).status, 401); // it takes a token
  const { token } = await anna.call<{ token: string }>("POST", "/api/backup/tokens", 201);
  assert.equal((await new Person(app, server).request("GET", "/api/photos/photo-of-stew", undefined, { Authorization: `Bearer ${token}` })).status, 401);
});
