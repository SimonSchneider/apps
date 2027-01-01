import assert from "node:assert/strict";
import { test } from "node:test";
import { Browser, edit, newId, Server } from "./server.ts";

const server = await Server.start();

interface Account {
  recent: boolean;
  handovers: { type: string; name: string; to: string }[];
}

/** Another device that someone signs in on. */
async function signedInAgain(as: Browser): Promise<Browser> {
  return server.login(as.user.name);
}

test("signing out the other devices", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const phone = await signedInAgain(anna.browser);
  assert.equal(phone.user.id, anna.id);
  const updates = await anna.listen();
  await phone.call("DELETE", "/auth/sessions", 204);
  await updates.ended;
  await anna.browser.call("GET", "/api/me", 401);
  await phone.call("GET", "/api/me", 200);
  await bert.browser.call("GET", "/api/me", 200);
  await server.browser().call("DELETE", "/auth/sessions", 401);
});

test("deleting an account takes what only that person sees, and leaves the rest to the others", async () => {
  const [anna, bert, cleo, dan] = await server.people("anna", "bert", "cleo", "dan");
  const secret = await anna.start("list", "Secret");
  await anna.add(secret, "Ring");
  const shared = await anna.start("list", "Shared");
  const milk = await anna.add(shared, "Milk");
  await anna.join(bert, shared, "viewer");
  await anna.join(cleo, shared, "editor");
  const both = await anna.start("list", "Both");
  await anna.join(bert, both, "owner");
  await anna.join(cleo, both, "editor");
  const theirs = await bert.start("list", "Bert's");
  await bert.join(anna, theirs, "editor");
  // Through a household, too.
  const home = await anna.start("household", "Home");
  await anna.join(dan, home, "editor");
  const food = newId("list");
  await anna.push(edit("list", food, food, { name: "Food" }, { household: home }));
  const alone = await anna.start("household", "Alone");
  const invite = await anna.browser.invite(shared);
  const { token } = await anna.browser.call<{ token: string }>("POST", "/api/backup/tokens", 201);

  const { recent, handovers } = await anna.browser.call<Account>("GET", "/api/account", 200);
  assert.ok(recent);
  assert.deepEqual(
    handovers.map(({ type, name, to }) => [type, name, to]),
    [["list", "Shared", cleo.browser.user.name], ["household", "Home", dan.browser.user.name], ["list", "Food", dan.browser.user.name]],
  );

  const updates = await cleo.listen();
  await anna.browser.call("DELETE", "/api/account", 409, { user: bert.id });
  const other = await signedInAgain(anna.browser);
  await anna.browser.call("DELETE", "/api/account", 204, { user: anna.id });
  await updates.wants("the list that she got");
  await other.call("GET", "/api/me", 401);
  assert.equal((await fetch(`${server.url}/api/backup`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  await dan.browser.call("GET", `/api/invites/${invite}`, 404);

  await cleo.has(shared, milk, both);
  assert.deepEqual([cleo.scopes.get(shared)!.role, cleo.scopes.get(both)!.role], ["owner", "editor"]);
  await bert.has(shared, milk, both, theirs);
  assert.deepEqual([bert.scopes.get(shared)!.role, bert.scopes.get(both)!.role], ["viewer", "owner"]);
  await dan.has(home, food);
  assert.deepEqual([dan.scopes.get(home)!.role, dan.scopes.get(food)!.role], ["owner", "owner"]);

  // Nobody can bring back what's gone, and she can start over.
  await bert.refused("forbidden", edit("list", secret, secret, { name: "Mine now" }));
  await bert.refused("forbidden", edit("household", alone, alone, { name: "Mine now" }));
  const again = await signedInAgain(anna.browser);
  assert.notEqual(again.user.id, anna.id);
  assert.deepEqual((await again.call<Account>("GET", "/api/account", 200)).handovers, []);
});

test("deleting an account takes having signed in just now", async () => {
  const server = await Server.start();
  const anna = await server.login("anna");
  await server.ahead(11 * 60);
  assert.equal((await anna.call<Account>("GET", "/api/account", 200)).recent, false);
  await anna.call("DELETE", "/api/account", 401, { user: anna.user.id });
  await anna.call("GET", "/api/me", 200);
  const again = await server.login("anna");
  await again.call("DELETE", "/api/account", 204, { user: anna.user.id });
  await anna.call("GET", "/api/me", 401);
});
