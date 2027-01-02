import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptInvite, createInvite } from "../../../../server/sharing.ts";
import { VIEWER } from "../../../../server/store.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

interface Item {
  id: string;
  name: string;
  kind?: string;
  in?: { name: string }[];
  note?: string;
  facts: { id: string; label: string; value: string }[];
}
interface Tree {
  name: string;
  things?: Tree[];
  places?: Tree[];
}

async function home() {
  const server = start(app);
  const anna = new Person(app, server, "Anna");
  const { id: property } = await anna.use<{ id: string }>("set_property", { name: "The cottage" });
  const use = <T>(tool: string, args: object = {}) => anna.use<T>(tool, { property, ...args });
  const places = async (...places: object[]) => (await use<{ places: Item[] }>("set_places", { places })).places;
  const things = async (...things: object[]) => (await use<{ things: Item[] }>("set_things", { things })).things;
  const read = () => use<{ places: Tree[]; things_without_a_place?: Tree[]; contacts: { id: string; name: string; about?: { name: string } }[] }>("read_property");
  return { server, anna, property, use, places, things, read };
}

const names = (rows: Tree[] = []): unknown[] => rows.map((r) => [r.name, ...names(r.things), ...names(r.places)]);

test("an agent fills in a property, and reads it", async () => {
  const { anna, property, use, places, things, read } = await home();
  const [house, yard] = await places({ name: " The  house " }, { name: "Yard", kind: "outdoors" });
  const [hall] = await places({ name: "Hall", inside: house!.id, facts: [{ label: "Paint", value: "S 0502-Y" }, { label: "Floor", value: "Pine" }, { label: "Lamp", value: "E27" }] });
  assert.deepEqual([house!.name, house!.kind, yard!.kind, hall!.kind], ["The house", "building", "outdoors", "room"]);
  // In the order given, though they were added at once.
  assert.deepEqual(hall!.facts.map((f) => f.label), ["Paint", "Floor", "Lamp"]);

  const [pump] = await things({ name: "Heat pump", place: hall!.id, make: "Nibe", bought: "2024-02-29", note: "Hums in winter." }, { name: "Ladder" });
  assert.deepEqual(pump!.in!.map((p) => p.name), ["The house", "Hall"]);
  await use("set_contacts", { contacts: [{ name: "Karin", role: "Plumber", about: pump!.id }] });

  const all = await read();
  assert.deepEqual(names(all.places), [["The house", ["Hall", ["Heat pump"]]], ["Yard"]]);
  assert.deepEqual(names(all.things_without_a_place), [["Ladder"]]);
  assert.deepEqual(all.contacts.map((c) => [c.name, c.about?.name]), [["Karin", "Heat pump"]]);
  assert.deepEqual(await anna.use("list_properties"), { properties: [{ id: property, name: "The cottage", places: 3, things: 2 }] });

  const { found, not_found } = await anna.use<{ found: object[]; not_found: string[] }>("read_details", { ids: [pump!.id, "no-such-id"] });
  assert.deepEqual(not_found, ["no-such-id"]);
  assert.deepEqual(found, [{ ...pump, contacts: [{ id: all.contacts[0]!.id, name: "Karin", role: "Plumber" }] }]);
});

test("an agent changes only what it says", async () => {
  const { use, places, things, read } = await home();
  const [house, barn] = await places({ name: "House" }, { name: "Barn" });
  const [hall] = await places({ name: "Hall", inside: house!.id });
  const [pump] = await things({ name: "Pump", place: hall!.id, serial: "123", note: "Old", facts: [{ label: "Filter", value: "G3" }, { label: "Oil", value: "None" }] });
  const filter = pump!.facts[0]!;
  const [changed] = await things({ id: pump!.id, place: barn!.id, facts: [{ id: filter.id, value: "G4" }, { label: "Fuse", value: "16 A" }] });
  assert.deepEqual(changed, { ...pump, in: [{ id: barn!.id, name: "Barn" }], facts: [{ ...filter, value: "G4" }, pump!.facts[1], changed!.facts[2]] });
  assert.equal((await things({ id: pump!.id, note: "" }))[0]!.note, undefined);
  await things({ id: pump!.id, place: "" });
  await places({ id: hall!.id, inside: "" });
  const all = await read();
  assert.deepEqual([names(all.places), names(all.things_without_a_place)], [[["Barn"], ["Hall"], ["House"]], [["Pump"]]]);

  const before = JSON.stringify(all);
  await places({ id: hall!.id, inside: house!.id });
  const inside = JSON.stringify(await read());
  assert.notEqual(inside, before);
  for (const [attempt, why] of [
    [() => places({ id: house!.id, inside: hall!.id }), /can't be inside itself/],
    [() => places({ id: house!.id, inside: house!.id }), /can't be inside itself/],
    [() => places({ name: "Attic" }, { name: " " }), /place needs a name/],
    [() => places({ name: "Attic", inside: pump!.id }), /no place/],
    [() => things({ name: "Saw", bought: "2027-02-30" }), /no such day/],
    [() => things({ name: "Saw", facts: [{ label: "Blade" }] }), /label and a value/],
    [() => things({ name: "Saw", facts: [{ id: filter.id, value: "x" }] }), /something else/],
    [() => things({ id: "no-such-id", name: "Saw" }), /no thing/],
    [() => use("set_contacts", { contacts: [{ name: "Karin", about: "no-such-id" }] }), /no place or thing/],
  ] as const) await assert.rejects(attempt(), why);
  // Not even what came before the mistake.
  assert.equal(JSON.stringify(await read()), inside);
});

test("an agent deletes a place with all that's in it", async () => {
  const { anna, property, use, places, things, read } = await home();
  const [house, barn] = await places({ name: "House" }, { name: "Barn", facts: [{ label: "Roof", value: "2019" }] });
  const [hall] = await places({ name: "Hall", inside: house!.id });
  const [pump] = await things({ name: "Pump", place: hall!.id, facts: [{ label: "Filter", value: "G4" }] });
  await anna.sync(
    anna.write("file", property, "file-aaaaaa", { about: pump!.id, upload: "upload-aaaa", name: "The plate", format: "image/jpeg", createdAt: 1 }),
    anna.write("file", property, "file-bbbbbb", { about: pump!.id, upload: "upload-bbbb", name: "Installation", format: "application/pdf", createdAt: 2 }),
  );
  const { found } = await anna.use<{ found: { photos: string[]; manuals: string[] }[] }>("read_details", { ids: [pump!.id] });
  assert.deepEqual([found[0]!.photos, found[0]!.manuals], [["The plate"], ["Installation"]]);
  await assert.rejects(use("delete_items", { ids: [house!.id, "no-such-id"] }), /Nothing was deleted/);
  assert.deepEqual(await use("delete_items", { ids: [pump!.id, house!.id, barn!.facts[0]!.id] }), {
    deleted: { places: ["House", "Hall"], things: ["Pump"], contacts: [], facts: ["Filter", "Roof"], photos: 1, manuals: 1 },
  });
  assert.deepEqual(names((await read()).places), [["Barn"]]);
  const { entities } = await anna.backup<{ entities: { type: string }[] }>();
  assert.deepEqual(entities.map((e) => e.type).sort(), ["place", "property"]);
});

test("an agent can do what its user can", async () => {
  const { server, anna, property, places, read } = await home();
  const [barn] = await places({ name: "Barn" });
  const [bert, eve] = [new Person(app, server, "Bert"), new Person(app, server, "Eve")];
  acceptInvite(server.store, bert.id, createInvite(server.store, anna.id, property, VIEWER));
  assert.deepEqual(await bert.use("read_property", { property }), { ...(await read()), read_only: true });
  const tries = [
    ["set_property", { name: "Mine" }],
    ["set_places", { places: [{ name: "Shed" }] }],
    ["set_things", { things: [{ name: "Saw" }] }],
    ["set_contacts", { contacts: [{ name: "Karin" }] }],
    ["delete_items", { ids: [barn!.id] }],
  ] as const;
  for (const [tool, args] of tries) {
    await assert.rejects(bert.use(tool, { property, ...args }), /not change it/);
    await assert.rejects(eve.use(tool, { property, ...args }), /no such property/);
  }
  assert.deepEqual(await eve.use("read_details", { ids: [barn!.id] }), { found: [], not_found: [barn!.id] });
  // Ids of one property don't work in another.
  const { id: other } = await anna.use<{ id: string }>("set_property", { name: "The flat" });
  await assert.rejects(anna.use("set_places", { property: other, places: [{ name: "Loft", inside: barn!.id }] }), /no place/);
  await assert.rejects(anna.use("delete_items", { property: other, ids: [barn!.id] }), /Nothing was deleted/);
});
