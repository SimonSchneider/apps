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
  const { found } = await anna.use<{ found: { photos: string[]; manuals: object[] }[] }>("read_details", { ids: [pump!.id] });
  assert.deepEqual([found[0]!.photos, found[0]!.manuals], [["The plate"], [{ id: "file-bbbbbb", name: "Installation" }]]);
  await assert.rejects(use("delete_items", { ids: [house!.id, "no-such-id"] }), /Nothing was deleted/);
  assert.deepEqual(await use("delete_items", { ids: [pump!.id, house!.id, barn!.facts[0]!.id] }), {
    deleted: { places: ["House", "Hall"], things: ["Pump"], contacts: [], guides: [], facts: ["Filter", "Roof"], tasks: [], log: [], reports: 0, photos: 1, manuals: 1 },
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
    ["set_guides", { guides: [{ name: "Winter" }] }],
    ["set_tasks", { today: "2027-01-02", tasks: [{ name: "Sweep", days_between: 1 }] }],
    ["complete_task", { task: "no-such-id", day: "2027-01-02" }],
    ["move_task", { task: "no-such-id", day: "2027-01-02" }],
    ["set_log", { log: [{ text: "Roof", day: "2026-01-02" }] }],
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

interface Guide {
  id: string;
  name: string;
  version: string;
  text: string;
  steps: { number: number; step: string; done: boolean }[];
}

test("an agent writes a guide, changes it and ticks it off", async () => {
  const { anna, property, use, things } = await home();
  const [pump] = await things({ name: "Pump" });
  const guides = async (...guides: object[]) => (await use<{ guides: Guide[] }>("set_guides", { guides })).guides;
  const readAll = async (id: string) => (await anna.use<{ guides: Guide[] }>("read_guides", { ids: [id] })).guides[0]!;
  const [guide] = await guides({ name: "Closing", occasion: "Winter", text: `## Water\n- [ ] Drain the **[pump](thing:${pump!.id})**\n- [ ] Open the taps\n` });
  const { id } = guide!;
  assert.deepEqual(guide!.steps, [{ number: 1, step: "Drain the pump", done: false }, { number: 2, step: "Open the taps", done: false }]);
  const tree = await use<{ guides: object[] }>("read_property");
  assert.deepEqual(tree.guides, [{ id, name: "Closing", occasion: "Winter" }]);
  // It's found from what it links to.
  assert.deepEqual((await anna.use<{ found: { guides: object[] }[] }>("read_details", { ids: [pump!.id] })).found[0]!.guides, [{ id, name: "Closing" }]);

  const tick = (args: object) => use<Guide>("tick_steps", { guide: id, ...args });
  const done = async () => (await readAll(id)).steps.map((s) => s.done);
  await tick({ steps: [{ number: 2, step: "Open the taps" }], done: true });
  assert.deepEqual(await done(), [false, true]);
  await assert.rejects(tick({ steps: [{ number: 1, step: "Open the taps" }], done: true }), /Step 1 isn't/);
  await assert.rejects(tick({ done: true }), /which steps/);

  // A step keeps its tick when others are written around it.
  const text = `- [ ] Call the neighbour\n${guide!.text}`;
  await assert.rejects(guides({ id, text }), /isn't the version/);
  const [changed] = await guides({ id, text, version: guide!.version });
  assert.deepEqual(await done(), [false, false, true]);
  await assert.rejects(guides({ id, text: "- [ ] Nothing", version: guide!.version }), /isn't the version/);
  await tick({ done: false });
  assert.deepEqual(await done(), [false, false, false]);

  // A photo that someone put in stays.
  const shown = `${changed!.text}\n\n![The cock](file:file-aaaaaa)`;
  await anna.sync(
    anna.write("file", property, "file-aaaaaa", { about: id, upload: "upload-aaaa", format: "image/jpeg" }),
    anna.write("file", property, "file-bbbbbb", { about: pump!.id, upload: "upload-bbbb", name: "Installation", format: "application/pdf" }),
    anna.write("guide", property, id, { text: shown }),
  );
  const { version } = await readAll(id);
  for (const [wrong, why] of [
    ["No photo", /would delete photos/],
    ["", /all of the text/],
    [`${shown}\n![x](file:other)`, /Only the user can add photos/],
    [`${shown}\n![x](file:file-bbbbbb)`, /Only the user can add photos/],
    [`${shown}\n**[x](thing:no-such-id)**`, /no thing with that id/],
  ] as const) await assert.rejects(guides({ id, text: wrong, version }), why);
  assert.equal((await readAll(id)).text, shown);
  // A manual can be linked to, with its id from read_details.
  const [linked] = await guides({ id, text: `${shown}\n\nSee [the manual](file:file-bbbbbb).`, version });
  assert.match(linked!.text, /file:file-bbbbbb/);
  await guides({ id, text: shown, version: linked!.version });
  // Without the text, it takes no version. What it links to can go, and it can still be changed.
  await guides({ id, name: "Closing for winter" });
  await use("delete_items", { ids: [pump!.id] });
  await guides({ id, text: `Hi\n\n${shown}`, version });

  const { deleted } = await use<{ deleted: object }>("delete_items", { ids: [id] });
  assert.deepEqual(deleted, { places: [], things: [], contacts: [], guides: ["Closing for winter"], facts: [], tasks: [], log: [], reports: 0, photos: 1 });
  const { entities } = await anna.backup<{ entities: { type: string }[] }>();
  assert.deepEqual(entities.map((e) => e.type), ["property"]);
});

test("an agent changes a guide from before guides had a text", async () => {
  const { anna, property, use } = await home();
  await anna.sync(
    anna.write("guide", property, "guide-aaaaa", { name: "Closing" }),
    anna.write("step", property, "step-aaaaaa", { guide: "guide-aaaaa", position: 0, text: "Drain", doneAt: 5 }),
    anna.write("step", property, "step-bbbbbb", { guide: "guide-aaaaa", position: 1, text: "Lock" }),
  );
  const { guides } = await anna.use<{ guides: Guide[] }>("read_guides", { ids: ["guide-aaaaa"] });
  const [{ text, version, steps }] = guides as [Guide];
  assert.deepEqual([text, steps.map((s) => s.done)], ["- [ ] Drain\n- [ ] Lock", [true, false]]);
  const changed = await use<{ guides: Guide[] }>("set_guides", { guides: [{ id: "guide-aaaaa", text: `${text}\n- [ ] Leave`, version }] });
  assert.deepEqual(changed.guides[0]!.steps.map((s) => [s.step, s.done]), [["Drain", true], ["Lock", false], ["Leave", false]]);
});

test("an agent sees what guests see, and can't choose it", async () => {
  const { anna, property, use, places } = await home();
  const [house] = await places({ name: "House", facts: [{ label: "Wi-Fi", value: "torpet" }, { label: "Alarm", value: "1234" }] });
  const [wifi, alarm] = house!.facts;
  const { contacts } = await use<{ contacts: { id: string }[] }>("set_contacts", { contacts: [{ name: "Karin", phone: "070" }] });
  await anna.sync(anna.write("fact", property, wifi!.id, { guests: true }), anna.write("contact", property, contacts[0]!.id, { guests: true }));
  const [changed] = await places({ id: house!.id, facts: [{ id: wifi!.id, value: "torpet-5g" }] });
  assert.deepEqual(changed!.facts, [{ ...wifi, value: "torpet-5g", shown_to_guests: true }, alarm]);
  assert.deepEqual((await use<{ contacts: object[] }>("read_property")).contacts, [{ ...contacts[0], shown_to_guests: true }]);
  await anna.sync(anna.write("guide", property, "guide-aaaaa", { name: "Sauna", guests: true }), anna.write("report", property, "report-aaaa", { text: "The tap drips", from: "Eva", createdAt: 0 }));
  const all = await use<{ guides: object[]; reports_from_guests?: object[] }>("read_property");
  assert.deepEqual([all.guides, all.reports_from_guests], [[{ id: "guide-aaaaa", name: "Sauna", shown_to_guests: true }], [{ id: "report-aaaa", text: "The tap drips", from: "Eva" }]]);
  await use("delete_items", { ids: ["report-aaaa"] });
  assert.equal((await use<{ reports_from_guests?: object[] }>("read_property")).reports_from_guests, undefined);
  await assert.rejects(places({ id: house!.id, facts: [{ id: alarm!.id, shown_to_guests: true }] }), /no argument/);
});
