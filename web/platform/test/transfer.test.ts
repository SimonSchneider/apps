import assert from "node:assert/strict";
import { test } from "node:test";
import type { SavedFile } from "../sync/protocol.ts";
import { packFile, unpackFile, uploadsOf, type Copying } from "../transfer.ts";

// Opening a file and making copies of what's in it is tested with every app's own types, in tests/app.

const fields = { file: "upload" } as Copying["uploads"];
const saved: SavedFile = {
  app: "my-app",
  version: 1,
  entities: [
    { id: "property-1", type: "property", scope: "property-1", fields: { name: "Hjälmaren ✓" } },
    { id: "file-aaaaa", type: "file", scope: "property-1", fields: { upload: "upload-aaa" } },
    { id: "file-bbbbb", type: "file", scope: "property-1", fields: { upload: "upload-bbb", words: "upload-ccc" } },
    { id: "file-ccccc", type: "file", scope: "property-1", fields: { upload: "upload-aaa" } },
    { id: "thing-aaaa", type: "thing", scope: "property-1", fields: { upload: "upload-zzz" } },
    { id: "file-ddddd", type: "file", scope: "property-1", fields: { upload: "../../etc" } },
  ],
};
const photos = new Map([["upload-aaa", new Blob(["the valve"], { type: "image/jpeg" })]]);
const uploads = { read: async (id: string) => photos.get(id) };

test("a file has the photos that its things refer to, once each, and says which it lacks", async () => {
  assert.deepEqual(uploadsOf(saved.entities, fields), ["upload-aaa", "upload-bbb"]);
  assert.deepEqual(uploadsOf(saved.entities), []);
  // A type can have several fields with a file.
  assert.deepEqual(uploadsOf(saved.entities, { file: ["upload", "words"] } as Copying["uploads"]), ["upload-aaa", "upload-bbb", "upload-ccc"]);
  const { file, missing } = await packFile(saved, fields, uploads);
  assert.equal(missing, 1);
  assert.match(await file.slice(0, 20).text(), /^my-app file 1 \d+\n/);

  const opened = (await unpackFile("my-app", file))!;
  assert.deepEqual(JSON.parse(opened.text), { ...saved, uploads: [{ id: "upload-aaa", type: "image/jpeg", size: 9 }] });
  assert.deepEqual(await Promise.all(opened.uploads.map(async ({ id, data }) => [id, data.type, await data.text()])), [["upload-aaa", "image/jpeg", "the valve"]]);
});

test("a file without photos, as from before there were any or from a backup, is its JSON", async () => {
  const json = JSON.stringify(saved);
  assert.deepEqual(await unpackFile("my-app", new Blob([json])), { text: json, uploads: [] });
  // Whether it's the app's is for whoever reads the JSON to say.
  assert.deepEqual(await unpackFile("my-app", new Blob(["something else"])), { text: "something else", uploads: [] });
});

test("a file that's cut short or was changed isn't opened", async () => {
  const { file } = await packFile(saved, fields, uploads);
  const json = JSON.stringify({ ...saved, uploads: [{ id: "upload-aaa", type: "image/jpeg", size: 9 }] });
  const size = new Blob([json]).size;
  for (const [what, wrong] of [
    ["the end is missing", file.slice(0, file.size - 1)],
    ["there's more after the end", new Blob([file, "x"])],
    ["the line has no end", new Blob(["my-app file 1 12"])],
    ["the length isn't a number", new Blob(["my-app file 1 many\n{}"])],
    ["the JSON is cut off", new Blob([`my-app file 1 ${size - 5}\n`, json])],
    ["a photo has a strange id", new Blob([`my-app file 1 ${size + 2}\n`, json.replace("upload-aaa", "../upload"), "the valve"])],
    ["a photo has a strange size", new Blob([`my-app file 1 ${size + 1}\n`, json.replace('"size":9', '"size":-9'), "the valve"])],
  ] as const) {
    assert.equal(await unpackFile("my-app", wrong), undefined, what);
  }
});
