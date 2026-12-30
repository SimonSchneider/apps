import assert from "node:assert/strict";
import { test } from "node:test";
import { edit, newId, on, Server } from "./server.ts";

const server = await Server.start();
const day = 24 * 3600;

test("edits of different fields are both kept, and the later one of the same", async () => {
  const [laptop] = await server.people("anna");
  const phone = laptop.another();
  const list = await laptop.start("list", "Food");
  const milk = await laptop.add(list, "Milk");
  await phone.has(list, milk);
  // Both edit offline, and the older edits arrive last.
  const [older, check, newer] = [edit("listItem", list, milk, { name: "Soy milk" }), edit("listItem", list, milk, { checked: true }), edit("listItem", list, milk, { name: "Oat milk" })];
  await laptop.push(newer);
  await phone.push(older, check);
  await laptop.sync();
  for (const device of [laptop, phone]) assert.deepEqual(device.entities.get(milk)!.fields, { name: "Oat milk", checked: true });
});

test("sending an edit again changes nothing", async () => {
  const [anna] = await server.people("anna");
  const list = newId("list");
  const edits = [edit("list", list, list, { name: "Food" }), edit("listItem", list, newId("item"), { name: "Milk" })];
  await anna.push(...edits);
  const before = anna.cursors[list];
  const updates = await anna.another().listen();
  await anna.push(...edits);
  assert.equal(anna.cursors[list], before);
  await updates.quiet("a retry");
});

test("a lot of data comes in parts", async () => {
  const [anna] = await server.people("anna");
  const all: string[] = [];
  for (let l = 0; l < 3; l++) {
    const list = newId("list");
    const items = Array.from({ length: 450 }, () => newId("item"));
    await anna.push(edit("list", list, list, { name: "Food" }), ...items.map((id) => edit("listItem", list, id, { name: "x" })));
    all.push(list, ...items);
  }
  await anna.has(...all);
  await anna.another().has(...all);
});

test("what's deleted goes away, and can come back", async () => {
  const [anna] = await server.people("anna");
  const phone = anna.another();
  const list = await anna.start("list", "Food");
  const milk = await anna.add(list, "Milk");
  await phone.has(list, milk);
  await anna.push(edit("listItem", list, milk, { deleted: true }));
  await phone.has(list);
  const fresh = anna.another();
  await fresh.sync();
  assert.ok(!fresh.entities.has(milk), "a new device was sent something deleted long ago");
  await anna.push(edit("listItem", list, milk, { deleted: false }));
  await fresh.has(list, milk);
});

test("edits are rejected one by one", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  const milk = await anna.add(list, "Milk");
  const tools = await bert.start("list", "Tools");
  const [unknown, item] = [newId("list"), newId("item")];

  await bert.refused("forbidden", edit("listItem", list, milk, { name: "Poison" }));
  await bert.refused("forbidden", edit("list", list, list, { name: "Mine now" }));
  await bert.refused("forbidden", edit("listItem", unknown, item, { name: "x" }));
  await bert.refused("conflict", edit("listItem", tools, milk, { name: "Stolen" }));
  await bert.has(tools);
  await anna.refused("invalid", edit("nope", list, item, { name: "x" }));
  await anna.refused("invalid", edit("listItem", list, item, { nope: "x" }));
  await anna.refused("invalid", edit("listItem", list, item, { name: 1 }));
  await anna.refused("invalid", edit("listItem", list, item, { name: "x".repeat(201) }));
  await anna.refused("invalid", edit("listItem", list, list, { name: "x" }));
  await anna.refused("invalid", edit("list", list, item, { name: "x" }));
  await anna.refused("invalid", edit("listItem", list, "short", { name: "x" }));
  await anna.refused("forbidden", edit("list", unknown, unknown, { name: "x" }, { create: false }));
  const bad = edit("listItem", list, item, { name: "x" }, { stamp: "zzz" });
  await anna.refused("invalid", bad);

  // One bad edit doesn't hold up the others.
  const good = newId("item");
  assert.deepEqual(await anna.sync(bad, edit("listItem", list, good, { name: "x" })), ["invalid", ""]);
  await anna.has(list, milk, good);
  assert.equal(anna.field(milk, "name"), "Milk");
});

test("nobody can sync as someone else", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = newId("list");
  await bert.browser.call("POST", "/api/sync", 409, { user: anna.id, device: bert.name, ops: [edit("list", list, list, { name: "Food" })], cursors: {} });
  await bert.has();
  await anna.has();
});

test("requests that make no sense are refused", async () => {
  const [anna] = await server.people("anna");
  for (const body of ["", "{", "[]", `{"user":1}`]) await anna.browser.call("POST", "/api/sync", 400, body);
});

test("a device whose clock runs ahead doesn't win forever", async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const ahead = (name: string) => edit("list", list, list, { name }, { stamp: "0fffffffffff0000-testtest" });
  await anna.push(ahead("one"), ahead("two"));
  assert.equal(anna.field(list, "name"), "two");
  await anna.push(edit("list", list, list, { name: "three" }, { stamp: `${(Date.now() + 1000).toString(16).padStart(12, "0")}0000-testtest` }));
  assert.equal(anna.field(list, "name"), "three");
});

test("cursors say where a device was, and nothing else", async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const cursor = anna.cursors[list]!;
  assert.ok(cursor >= 2 ** 52 && cursor < 2 ** 53, `${cursor}`);
  await anna.sync();
  assert.equal(anna.cursors[list], cursor);
  assert.equal(anna.scopes.get(list)!.reset, false);
  // Before there were cursors, devices had the server's own numbers. Others are
  // from a database that was restored to an earlier day.
  for (const unknown of [1, 1000, cursor + 1]) {
    anna.cursors[list] = unknown;
    anna.entities.set("item-gone", { id: "item-gone", type: "listItem", scope: list, fields: {}, stamps: {} });
    await anna.has(list);
  }
});

test("a restart keeps the data, the sessions and the cursors", async () => {
  const server = await Server.start();
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const cursor = anna.cursors[list];
  await server.stop();
  await server.run();
  await anna.has(list);
  assert.equal(anna.cursors[list], cursor);
  await anna.another().has(list);
});

test("devices get over a restored backup", async () => {
  const server = await Server.start();
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  await server.stop();
  server.backUp();
  await server.run();
  const lost = await anna.add(list, "Coffee");
  const other = anna.another();
  await other.has(list, lost);
  await server.stop();
  server.restore();
  await server.run();

  // Another device makes the first change afterwards, which gets a number that
  // was used before.
  const fresh = anna.another();
  const butter = await fresh.add(list, "Butter");
  await fresh.has(list, butter);
  await anna.has(list, butter);
  // And one comes back after more has happened, with an edit to send.
  const salt = await fresh.add(list, "Salt");
  const milk = await other.add(list, "Milk");
  await other.has(list, butter, salt, milk);
  await fresh.has(list, butter, salt, milk);
});

test("a device that was away for months gets everything again", async () => {
  const server = await Server.start();
  const [anna] = await server.people("anna");
  const phone = anna.another();
  const list = await anna.start("list", "Food");
  await phone.has(list);
  await server.ahead(91 * day);
  const salt = await anna.add(list, "Salt");
  await phone.sync();
  assert.equal(phone.scopes.get(list)!.reset, true);
  await phone.has(list, salt);
});

test("what's overwritten is kept for everyone", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const book = await anna.start("book", "Weekdays");
  const [stew, onion] = [newId("stew"), newId("onion")];
  await anna.push(
    edit("recipe", book, stew, { title: "stew", servings: 4 }),
    edit("ingredient", book, onion, { recipe: stew, text: "1 onion", quantity: 1, name: "onion" }),
  );
  await anna.join(bert, book, "editor");
  const change = (text: string, quantity: number) => edit("ingredient", book, onion, { text, quantity, name: "onion" }, { was: { text: "1 onion" } });
  const mine = on("annaanna", change("2 onion", 2));
  await bert.push(on("bertbert", change("3 onion", 3)));
  await anna.push(mine);
  await anna.push(mine); // the first answer got lost
  await bert.sync();
  for (const device of [anna, bert]) {
    assert.equal(device.field(onion, "text"), "3 onion");
    assert.equal(device.field(onion, "quantity"), 3);
    const kept = device.overwritten();
    assert.equal(kept.length, 1);
    const { about, entity, kind, field, value } = kept[0]!.fields;
    assert.deepEqual({ about, entity, kind, field, value }, { about: stew, entity: onion, kind: "ingredient", field: "text", value: "2 onion" });
  }
});

test("adding to an amount counts once for each device", async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const add = (device: string, item: string, sum: string, added: string) => on(device, edit("listItem", list, item, { quantity: sum }, { was: { quantity: "500 g" }, add: { quantity: added } }));
  const potatoes = async (): Promise<string> => {
    const id = newId("item");
    await anna.push(edit("listItem", list, id, { name: "Potatis", quantity: "500 g" }));
    return id;
  };
  let item = await potatoes();
  const [a, b] = [add("phoneaaa", item, "800 g", "300 g"), add("phonebbb", item, "1500 g", "1000 g")];
  await anna.push(a, b);
  await anna.push(b, a);
  assert.equal(anna.field(item, "quantity"), "1800 g");
  // Also if both add the same.
  item = await potatoes();
  const same = [add("phoneaaa", item, "800 g", "300 g"), add("phonebbb", item, "800 g", "300 g")];
  await anna.push(...same);
  await anna.push(...same.toReversed());
  assert.equal(anna.field(item, "quantity"), "1100 g");
  assert.equal(anna.overwritten().length, 0);
  await anna.refused("invalid", { ...add("phoneccc", item, "1 kg", "300 g"), was: { quantity: 3 } });
});
