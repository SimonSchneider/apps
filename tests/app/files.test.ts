// What everyone can count on in every app: what they have can be saved as a
// file, by the app and by a program with a backup token, and opening that file
// in an account that has nothing gives them all of it back. And it's gone once
// they delete their account.
//
// It runs in an app's folder, as part of `make test`, and takes what's special
// about the app from its web/test/files.ts.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { App } from "../../server/app.ts";
import { Person, start } from "../../server/testing.ts";
import type { AppData } from "../../web/platform/schema.ts";
import type { Json } from "../../web/platform/sync/protocol.ts";
import { Storage } from "../../web/platform/sync/storage.ts";
import { Store } from "../../web/platform/sync/store.ts";
import { addCopies, readSaved, saveAll } from "../../web/platform/transfer.ts";
// Only so that the types say something: the app that it runs for isn't known here.
import type {} from "../server/app/app.ts";
import type { FilesTest } from "./files.ts";

const here = process.cwd();
const { app } = (await import(join(here, "server/app.ts"))) as { app: App };
const { data } = (await import(join(here, "web/src/data.ts"))) as { data: AppData };
const { files } = (await import(join(here, "web/test/files.ts"))) as { files: FilesTest };

interface Thing {
  id: string;
  type: string;
  scope: string;
  fields: Record<string, Json>;
}

const { copying } = files;
const save = files.save ?? ((store: Store) => JSON.stringify(saveAll(store)));
const open =
  files.open ??
  ((store: Store, text: string) => {
    const saved = readSaved(store, text, copying);
    assert.ok(saved, `a file of ${app.name}`);
    addCopies(store, saved, copying!, (name) => `${name} (copy)`);
  });

const { declared } = app.schema;
const leftOut = files.leftOut ?? [];
const changes = (type: string, field: string) => files.changes?.includes(`${type}.${field}`) ?? false;

/** Someone with a device, whose edits the server has to take. */
async function someone(server: ReturnType<typeof start>, name: string) {
  const person = new Person(app, server, name);
  const store = await Store.open(person.id, await Storage.open(data, person.id));
  const sync = async () => {
    await store.saved();
    for (let more = true; more; ) {
      const ops = store.pending();
      const answer = await person.call<Awaited<ReturnType<Person["sync"]>>>("POST", "/api/sync", 200, { user: person.id, ops, cursors: store.cursors() });
      assert.deepEqual(answer.results.filter(Boolean), [], "the server took every edit");
      await store.applySync(ops, answer, 0);
      more = store.unsyncedCount > 0 || !!answer.more;
    }
  };
  return { person, store, sync };
}

const thingsIn = (store: Store): Thing[] => Object.keys(declared).flatMap((type) => store.all(type as never).map(({ id, type: _, scope, ...fields }: { id: string; type: string; scope: string }) => ({ id, type, scope, fields: fields as Thing["fields"] })));

/** Something of every type, with a value in every field. */
async function withEverything(store: Store): Promise<void> {
  await files.examples(store);
  store.batch(() => {
    for (const { id, type, fields } of thingsIn(store)) {
      const filled = Object.entries(declared[type]!.fields).flatMap(([name, f]) =>
        fields[name] !== f.default || f.kind === "ref" || files.unfilled?.includes(`${type}.${name}`) ? [] : [[name, { string: "x", number: 7, bool: true }[f.kind]]],
      );
      if (filled.length > 0) store.update(store.get(type as never, id)!, Object.fromEntries(filled));
    }
  });
  const types = new Set(thingsIn(store).map((t) => t.type));
  for (const type of Object.keys(declared)) assert.ok(types.has(type) || leftOut.includes(type), `web/test/files.ts has no example of the type ${type}`);
}

/**
 * Everything as text that doesn't depend on ids: what refers to something says
 * what that is. Two accounts with the same things give the same.
 */
function described(things: Thing[], user: string): string[] {
  const byId = new Map(things.map((t) => [t.id, t]));
  const ids = new RegExp([...byId.keys(), ...(user ? [user] : [])].sort((a, b) => b.length - a.length).join("|"), "g");
  const describe = (t: Thing, depth: number): string => {
    const fields = Object.entries(declared[t.type]!.fields).flatMap(([name, f]) => {
      const value = t.fields[name] ?? f.default;
      if (value === f.default || changes(t.type, name)) return [];
      return [[name, typeof value === "string" ? value.replace(ids, (id) => (id === user ? "<user>" : depth > 0 ? `<${describe(byId.get(id)!, depth - 1)}>` : "<…>")) : value]];
    });
    return `${t.type} ${JSON.stringify(Object.fromEntries(fields))}${depth > 0 && t.id !== t.scope ? ` in ${describe(byId.get(t.scope)!, 0)}` : ""}`;
  };
  return things.filter((t) => !leftOut.includes(t.type)).map((t) => describe(t, 2)).sort();
}

test("what's saved can be opened in another account, and is all there", async () => {
  const server = start(app);
  const anna = await someone(server, "Anna");
  await withEverything(anna.store);
  await anna.sync();
  const all = described(thingsIn(anna.store), anna.person.id);
  const backup = await anna.person.backup<{ app: string; version: number }>();
  const saved = { "a file from the app": await save(anna.store), "a backup": JSON.stringify(backup) };
  for (const [what, text] of Object.entries(saved)) {
    const { app: from, version } = JSON.parse(text) as { app: string; version: number };
    assert.deepEqual([from, version], [app.id, 1], `${what} says what it is`);
    const other = await someone(server, what);
    await open(other.store, text);
    await other.sync();
    assert.deepEqual(described(thingsIn(other.store), other.person.id), all, what);
    // And it's on the server: another device gets the same.
    const answer = await other.person.sync();
    assert.ok(answer.changes.length > 0 && answer.changes.length >= thingsIn(other.store).length, what);
  }
  assert.deepEqual(described(thingsIn(anna.store), anna.person.id), all, "nothing changed where it came from");
});

test("another app's file isn't opened", async () => {
  const server = start(app);
  const anna = await someone(server, "Anna");
  await withEverything(anna.store);
  const other = await someone(server, "Bert");
  const text = JSON.stringify({ ...(JSON.parse(await save(anna.store)) as object), app: "another" });
  await assert.rejects(async () => open(other.store, text));
  await assert.rejects(async () => open(other.store, "{}"));
  await assert.rejects(async () => open(other.store, "not JSON"));
  assert.deepEqual(thingsIn(other.store), []);
});

test("deleting an account leaves nothing of it on the server", async () => {
  const server = start(app);
  const anna = await someone(server, "Anna");
  await withEverything(anna.store);
  await anna.sync();
  await anna.person.backup(); // which makes a token
  await anna.person.call("DELETE", "/api/account", 204, { user: anna.person.id });
  const { db } = server.store;
  assert.deepEqual(db.all<{ left: string }>("SELECT DISTINCT fields || stamps AS left FROM entities").map((e) => e.left), ['{"deleted":true}{}']);
  for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT IN ('entities', 'scopes')")) { // which keep ids
    assert.ok(!JSON.stringify(db.all(`SELECT * FROM "${name}"`)).includes(anna.person.id), name);
  }
});

// Files that older versions saved. Never change one, as people have such files.
const folder = join(here, "testdata/saved");
for (const name of existsSync(folder) ? readdirSync(folder) : []) {
  test(`an old file still opens: ${name}`, async () => {
    const text = readFileSync(join(folder, name), "utf8");
    const { user = "", entities, records } = JSON.parse(text) as { user?: string; entities: Thing[]; records?: { id: string }[] };
    const other = await someone(start(app), "Anna");
    await open(other.store, text);
    await other.sync();
    if (records) {
      // Workout's have the same ids everywhere.
      const byId = (all: { id: string }[]) => all.toSorted((a, b) => (a.id < b.id ? -1 : 1));
      assert.deepEqual(byId(JSON.parse(await save(other.store)).records), byId(records));
    } else assert.deepEqual(described(thingsIn(other.store), other.person.id), described(entities, user));
  });
}
