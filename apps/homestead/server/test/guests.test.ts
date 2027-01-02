import assert from "node:assert/strict";
import { test } from "node:test";
import { Person, start } from "../../../../server/testing.ts";
import type { GuestView } from "../../web/src/guests.ts";
import { app } from "../app.ts";

const LINK = "/api/properties/property-aaa/guest-link";

/** Anna's property, with something for guests, and as much that isn't. */
async function cottage() {
  const server = start(app);
  const [anna, guest] = [new Person(app, server, "Anna"), new Person(app, server)];
  const write = (type: string, id: string, fields: Parameters<Person["write"]>[3]) => anna.write(type, "property-aaa", id, fields);
  await anna.sync(
    write("property", "property-aaa", { name: "The cottage" }),
    write("place", "place-aaaaa", { name: "Main house", note: "The alarm is behind the clock", createdAt: 1 }),
    write("place", "place-bbbbb", { name: "Hall", inside: "place-aaaaa", createdAt: 2 }),
    write("thing", "thing-aaaaa", { name: "Safe", serial: "0123", place: "place-bbbbb", createdAt: 3 }),
    write("fact", "fact-aaaaaa", { about: "place-bbbbb", label: "Fire extinguisher", value: "By the door", guests: true, createdAt: 4 }),
    write("fact", "fact-bbbbbb", { about: "thing-aaaaa", label: "Code", value: "4711", createdAt: 5 }),
    write("contact", "contact-aaa", { name: "Simon", role: "Host", phone: "070-123 45 67", email: "host@example.com", note: "Away in July", guests: true, createdAt: 6 }),
    write("contact", "contact-bbb", { name: "Karin Berg", phone: "070-765 43 21", createdAt: 7 }),
  );
  const see = (token: string, status = 200) => guest.call<GuestView>("GET", `/api/guest/${token}`, status);
  return { server, anna, guest, write, see };
}

test("guests see what's marked for them, and nothing else", async () => {
  const { anna, write, see } = await cottage();
  assert.deepEqual(await anna.call("GET", LINK, 200), { token: null });
  const { token } = await anna.call<{ token: string }>("PUT", LINK, 200);
  assert.deepEqual(await see(token), {
    property: "The cottage",
    guides: [],
    facts: [{ about: "Main house › Hall", label: "Fire extinguisher", value: "By the door" }],
    contacts: [{ name: "Simon", role: "Host", phone: "070-123 45 67" }],
  });

  // No longer marked, deleted, or about something that is.
  await anna.sync(write("contact", "contact-aaa", { guests: false }), write("place", "place-bbbbb", { deleted: true }));
  assert.deepEqual(await see(token), { property: "The cottage", guides: [], facts: [], contacts: [] });
});

test("the link opens nothing else, and says nothing about the guest", async () => {
  const { anna, guest } = await cottage();
  const { token } = await anna.call<{ token: string }>("PUT", LINK, 200);
  const tries: Record<string, string>[] = [{ Authorization: `Bearer ${token}` }, { Cookie: `homestead_session=${token}` }];
  for (const headers of tries) {
    assert.equal((await guest.request("GET", "/api/me", undefined, headers)).status, 401);
    assert.equal((await guest.request("GET", "/api/backup", undefined, headers)).status, 401);
  }
  const res = await guest.request("GET", `/api/guest/${token}`);
  assert.deepEqual([res.headers.get("Set-Cookie"), res.headers.get("Cache-Control")], [null, "no-store"]);
  for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await guest.request(method, `/api/guest/${token}`)).status, 404);
});

test("a link stays until an owner turns it off, and the next one is another", async () => {
  const { anna, see } = await cottage();
  const { token } = await anna.call<{ token: string }>("PUT", LINK, 200);
  assert.deepEqual(await anna.call("PUT", LINK, 200), { token });
  assert.deepEqual(await anna.call("GET", LINK, 200), { token });
  await anna.call("DELETE", LINK, 204);
  await see(token, 404);
  const next = await anna.call<{ token: string }>("PUT", LINK, 200);
  assert.notEqual(next.token, token);
  await see(token, 404);
  await see(next.token);
  await see("nope", 404);
});

test("only owners have the link", async () => {
  const { server, anna } = await cottage();
  const [bert, cecilia] = [new Person(app, server, "Bert"), new Person(app, server, "Cecilia")];
  const invite = await anna.call<{ token: string }>("POST", "/api/scopes/property-aaa/invites", 201, { role: "editor" });
  await bert.call("POST", `/api/invites/${invite.token}/accept`, 200);
  for (const method of ["GET", "PUT", "DELETE"]) {
    assert.equal((await bert.request(method, LINK)).status, 403);
    assert.equal((await cecilia.request(method, LINK)).status, 404);
    assert.equal((await new Person(app, server).request(method, LINK)).status, 401);
  }
});

test("a property that's deleted has no guests", async () => {
  const { anna, write, see } = await cottage();
  const { token } = await anna.call<{ token: string }>("PUT", LINK, 200);
  await anna.sync(write("property", "property-aaa", { deleted: true }));
  await see(token, 404);
});

test("a guest's report reaches everyone in the property, and the link writes nothing else", async () => {
  const { server, anna, guest, write } = await cottage();
  const { token } = await anna.call<{ token: string }>("PUT", LINK, 200);
  const report = (body: object, status: number) => guest.call("POST", `/api/guest/${token}/reports`, status, body);
  await report({ text: " The tap drips ", from: "Elsa", type: "guide", id: "fact-bbbbbb" }, 204);
  const reports = async () => (await anna.sync()).changes.filter((e) => e.type === "report" && !e.fields["deleted"]);
  const [made, ...others] = await reports();
  assert.deepEqual([made!.fields, others], [{ text: "The tap drips", from: "Elsa", createdAt: made!.fields["createdAt"] }, []]);

  for (const wrong of [{}, { text: "  " }, { text: 1 }, { text: "x".repeat(2001) }, { text: "x", from: "x".repeat(101) }]) await report(wrong, 400);
  await guest.call("POST", "/api/guest/nope/reports", 404, { text: "Hello" });

  // It's gone once it's taken care of, and comes back like anything else.
  await anna.sync(write("report", made!.id, { deleted: true }));
  assert.deepEqual(await reports(), []);

  // Not more than 20 a day, also if they were taken care of.
  for (let i = 1; i < 20; i++) await report({ text: `Number ${i}` }, 204);
  await report({ text: "One too many" }, 429);
  const now = server.store.now();
  server.store.now = () => now + 25 * 3_600_000;
  await report({ text: "The next day" }, 204);
});

test("guests read the guides that are for them, with the photos in them and no others", async () => {
  const { anna, guest, write, see } = await cottage();
  const jpeg = (text: string) => new Uint8Array([0xff, 0xd8, 0xff, ...Buffer.from(text)]);
  for (const id of ["stove", "other", "safe"]) await anna.request("PUT", `/api/uploads/upload-${id}`, jpeg(id));
  const text = "- [ ] Open the damper\n  ![The damper](file:file-stove)\n\nNot ![](file:file-safe), see [the safe](thing:thing-aaaaa).";
  await anna.sync(
    write("guide", "guide-stove", { name: "Lighting the stove", occasion: "Winter", about: "thing-aaaaa", text, guests: true, createdAt: 1 }),
    write("guide", "guide-other", { name: "The safe", text: "![](file:file-other)", createdAt: 2 }),
    write("guide", "guide-steps", { name: "Before you leave", guests: true, createdAt: 3 }),
    write("step", "step-aaaaaa", { guide: "guide-steps", position: 0, text: "Lock the door", doneAt: 5 }),
    write("file", "file-stove", { about: "guide-stove", upload: "upload-stove", format: "image/jpeg" }),
    write("file", "file-unused", { about: "guide-stove", upload: "upload-safe", format: "image/jpeg" }),
    write("file", "file-other", { about: "guide-other", upload: "upload-other", format: "image/jpeg" }),
    write("file", "file-safe", { about: "thing-aaaaa", upload: "upload-safe", format: "image/jpeg" }),
  );
  const { token } = await anna.call<{ token: string }>("PUT", LINK, 200);
  assert.deepEqual((await see(token)).guides, [
    { id: "guide-stove", name: "Lighting the stove", text, photos: ["file-stove"] },
    { id: "guide-steps", name: "Before you leave", text: "- [ ] Lock the door", photos: [] },
  ]);
  const photo = (file: string, by = token) => guest.request("GET", `/api/guest/${by}/photos/${file}`);
  const res = await photo("file-stove");
  assert.deepEqual([res.status, res.headers.get("Content-Type"), new Uint8Array(await res.arrayBuffer())], [200, "image/jpeg", jpeg("stove")]);
  // Of another guide, of a thing that the text shows, not in the text, and by the id of the photo itself.
  for (const file of ["file-other", "file-safe", "file-unused", "upload-stove"]) assert.equal((await photo(file)).status, 404, file);
  assert.equal((await photo("file-stove", "nope")).status, 404);
  assert.equal((await guest.request("GET", "/api/uploads/upload-stove")).status, 401);

  await anna.sync(write("guide", "guide-stove", { guests: false }));
  assert.equal((await photo("file-stove")).status, 404);
});
