// The cases that the web app's merging has to agree with, see
// web/platform/test/merge.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Fields, Op } from "../../web/platform/sync/protocol.ts";
import { newId, Server, type Device } from "./server.ts";

const cases = <T>(file: string): T[] => JSON.parse(readFileSync(new URL(`../../web/platform/test/testdata/${file}`, import.meta.url), "utf8"));

const server = await Server.start();
const [cook] = await server.people("cook");
const [list, book, recipe] = [await cook.start("list", "Food"), await cook.start("book", "Weekdays"), newId("recipe")];
const base = { scope: book, id: recipe, type: "recipe" };
await cook.push({ ...base, fields: { title: "stew" }, stamp: "0190000000000000-testtest" });

let hours = 0;
/** The server knows edits by their stamps, so each case gets hours of its own. */
function later(): (stamp: string) => string {
  const by = ++hours * 0x1000000;
  return (stamp) => (Number.parseInt(stamp.slice(0, 12), 16) + by).toString(16).padStart(12, "0") + stamp.slice(12);
}

/** The scope of a type, and the fields that an entity there has to have. */
const place = (type: string): { scope: string; needs: Fields } => ({ scope: type === "listItem" ? list : book, needs: ["ingredient", "step"].includes(type) ? { recipe } : {} });

async function edited(device: Device, type: string, id: string, edits: Partial<Op>[]): Promise<Fields> {
  for (const e of edits) await device.push({ type, id, scope: place(type).scope, fields: {}, stamp: "", ...e });
  const { ...fields } = device.entities.get(id)!.fields;
  for (const name of Object.keys(place(type).needs)) delete fields[name];
  return fields;
}

interface Case {
  name: string;
  fields: Fields;
  stamps: Record<string, string>;
  writes: { stamp: string; fields: Fields }[];
  want: Fields;
}

for (const c of cases<Case>("merge.json")) {
  test(`merge: ${c.name}`, async () => {
    // Arrival order must not matter, nor must a retry.
    for (const writes of [c.writes, c.writes.toReversed(), [...c.writes.toReversed(), ...c.writes]]) {
      const stamp = later();
      const before = Object.entries(c.fields).map(([name, value]) => ({ fields: { [name]: value }, stamp: stamp(c.stamps[name]!) }));
      assert.deepEqual(await edited(cook, "listItem", newId("item"), [...before, ...writes.map((w) => ({ ...w, stamp: stamp(w.stamp) }))]), c.want);
    }
  });
}

interface Conflict {
  name: string;
  type: string;
  fields: Fields;
  edits: Op[];
  want: Fields;
  lost?: Fields;
}

for (const c of cases<Conflict>("conflicts.json")) {
  test(`conflict: ${c.name}`, async () => {
    const [id, stamp] = [newId("thing"), later()];
    const before = { fields: { ...c.fields, ...place(c.type).needs }, stamp: stamp("0190000000000000-original") };
    assert.deepEqual(await edited(cook, c.type, id, [before, ...c.edits.map((e) => ({ ...e, stamp: stamp(e.stamp) }))]), c.want);
    const lost = cook.overwritten().filter((o) => o.fields["entity"] === id);
    assert.deepEqual(Object.fromEntries(lost.map((o) => [o.fields["field"], o.fields["value"]])), Object.fromEntries(Object.entries(c.lost ?? {}).map(([name, value]) => [name, String(value)])));
  });
}
