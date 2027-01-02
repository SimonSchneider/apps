import assert from "node:assert/strict";
import { test } from "node:test";
import type { Export } from "../../../../server/backups.ts";
import { Person, start } from "../../../../server/testing.ts";
import { toWords } from "../../web/src/manuals.ts";
import { app } from "../app.ts";

// What every app does is tested in tests/server. This is about whether it's
// put together right.
test("properties are kept with what's in them, and are in the backup", async () => {
  const anna = new Person(app, start(app), "Anna");
  await anna.sync(
    anna.write("property", "property-aaa", "property-aaa", { name: "The cottage" }),
    anna.write("place", "property-aaa", "place-aaaaa", { name: "Barn", kind: "building", createdAt: 1 }),
    anna.write("thing", "property-aaa", "thing-aaaaa", { name: "Mower", place: "place-aaaaa", createdAt: 2 }),
    anna.write("fact", "property-aaa", "fact-aaaaaa", { about: "thing-aaaaa", label: "Blades", value: "3 of 5938428-02", createdAt: 3 }),
    anna.write("guide", "property-aaa", "guide-aaaaa", { name: "Closing for winter", about: "place-aaaaa", occasion: "Winter", text: "- [ ] Drain the [mower](thing:thing-aaaaa)", createdAt: 4 }),
    anna.write("tick", "property-aaa", "guide-aaaaa-t-1", { guide: "guide-aaaaa", item: "drain the mower", doneAt: 5 }),
    // From before guides had a text.
    anna.write("step", "property-aaa", "step-aaaaaa", { guide: "guide-aaaaa", position: 0, text: "Drain the mower", about: "thing-aaaaa", doneAt: 5 }),
    anna.write("contact", "property-aaa", "contact-aaa", { name: "Karin Berg", role: "Plumber", phone: "070-123 45 67", createdAt: 6 }),
    anna.write("file", "property-aaa", "file-aaaaaa", { about: "thing-aaaaa", upload: "upload-aaaa", name: "The rating plate", format: "image/jpeg", createdAt: 7 }),
  );
  assert.deepEqual(
    (await anna.backup<Export>()).entities.map((e) => [e.type, e.fields["name"] ?? e.fields["label"]]),
    [["property", "The cottage"], ["place", "Barn"], ["thing", "Mower"], ["fact", "Blades"], ["guide", "Closing for winter"], ["tick", undefined], ["step", undefined], ["contact", "Karin Berg"], ["file", "The rating plate"]],
  );
});

const jpeg = (text: string) => new Uint8Array([0xff, 0xd8, 0xff, ...Buffer.from(text)]);

test("a manual's text is kept next to it, as plain text whatever it says, for those who can see the manual", async () => {
  const server = start(app);
  const [anna, bert] = [new Person(app, server, "Anna"), new Person(app, server, "Bert")];
  const text = (said: string) => new TextEncoder().encode(said);
  const words = toWords(["Installation", "<script>alert(1)</script> Alarm 220"]);
  assert.equal((await anna.request("PUT", "/api/uploads/upload-pdf1", text("%PDF-1.7 the manual"))).status, 204);
  assert.equal((await anna.request("PUT", "/api/uploads/upload-txt1", text(words))).status, 204);
  // Only what starts as such a text does.
  assert.equal((await anna.request("PUT", "/api/uploads/upload-txt2", text("Alarm 220"))).status, 415);
  assert.equal((await anna.request("PUT", "/api/uploads/upload-txt3", text(` ${words}`))).status, 415);
  await anna.sync(
    anna.write("property", "property-aaa", "property-aaa", { name: "The cottage" }),
    anna.write("file", "property-aaa", "file-aaaaaa", { about: null, upload: "upload-pdf1", words: "upload-txt1", name: "The manual", format: "application/pdf", createdAt: 1 }),
  );
  const res = await anna.request("GET", "/api/uploads/upload-txt1");
  assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("X-Content-Type-Options"), await res.text()], [200, "text/plain; charset=utf-8", "nosniff", words]);
  assert.equal((await bert.request("GET", "/api/uploads/upload-txt1")).status, 404);
  // Both are in the backup, and the text is what the field refers to, so it isn't tidied away.
  assert.deepEqual((await anna.backup<Export & { uploads: unknown }>()).uploads, [
    { id: "upload-pdf1", type: "application/pdf", size: 19 },
    { id: "upload-txt1", type: "text/plain; charset=utf-8", size: words.length },
  ]);
});

test("a photo is for those who can see what it's of, and is in the backup", async () => {
  const server = start(app);
  const [anna, bert] = [new Person(app, server, "Anna"), new Person(app, server, "Bert")];
  assert.equal((await anna.request("PUT", "/api/uploads/upload-aaaa", jpeg("the valve"))).status, 204);
  assert.equal((await anna.request("PUT", "/api/uploads/upload-bbbb", new TextEncoder().encode("<svg onload='alert(1)'/>"))).status, 415);
  await anna.sync(
    anna.write("property", "property-aaa", "property-aaa", { name: "The cottage" }),
    anna.write("thing", "property-aaa", "thing-aaaaa", { name: "Pump", createdAt: 1 }),
    anna.write("file", "property-aaa", "file-aaaaaa", { about: "thing-aaaaa", upload: "upload-aaaa", name: "The valve", format: "image/jpeg", createdAt: 2 }),
  );
  const res = await anna.request("GET", "/api/uploads/upload-aaaa");
  assert.deepEqual([res.status, res.headers.get("Content-Type"), new Uint8Array(await res.arrayBuffer())], [200, "image/jpeg", jpeg("the valve")]);
  assert.equal((await bert.request("GET", "/api/uploads/upload-aaaa")).status, 404);
  assert.deepEqual((await anna.backup<Export & { uploads: unknown }>()).uploads, [{ id: "upload-aaaa", type: "image/jpeg", size: 12 }]);
});

test("a server with nowhere to keep photos says so, and does everything else", async () => {
  const anna = new Person(app, start(app, {}, { bytes: null }), "Anna");
  assert.equal((await anna.request("PUT", "/api/uploads/upload-aaaa", jpeg("the valve"))).status, 503);
  await anna.sync(anna.write("property", "property-aaa", "property-aaa", { name: "The cottage" }), anna.write("file", "property-aaa", "file-aaaaaa", { upload: "upload-aaaa", format: "image/jpeg" }));
  assert.equal((await anna.request("GET", "/api/uploads/upload-aaaa")).status, 404);
  assert.equal((await anna.backup<Export>()).entities.length, 2);
});
