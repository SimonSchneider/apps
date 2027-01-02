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
    facts: [{ about: "Main house › Hall", label: "Fire extinguisher", value: "By the door" }],
    contacts: [{ name: "Simon", role: "Host", phone: "070-123 45 67" }],
  });

  // No longer marked, deleted, or about something that is.
  await anna.sync(write("contact", "contact-aaa", { guests: false }), write("place", "place-bbbbb", { deleted: true }));
  assert.deepEqual(await see(token), { property: "The cottage", facts: [], contacts: [] });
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
