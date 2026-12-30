import assert from "node:assert/strict";
import { test } from "node:test";
import { edit, newId, Server, worker } from "./server.ts";

const server = await Server.start();

interface Sharing {
  members: { id: string; name: string; role: string }[];
  households: { id: string; name: string; role: string }[];
  invites: { id: string; role: string; expiresAt: number }[];
}

test("people see a list while it's shared with them", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const secret = await anna.start("list", "Secret");
  const list = await anna.start("list", "Food");
  const milk = await anna.add(list, "Milk");
  await bert.has();
  await bert.browser.call("GET", `/api/scopes/${list}/sharing`, 404);

  await anna.join(bert, list, "editor");
  await bert.has(list, milk);
  assert.equal(bert.scopes.get(list)!.members, 2);
  const eggs = await bert.add(list, "Eggs");
  await anna.has(secret, list, milk, eggs);

  await anna.setRole(list, bert, "viewer");
  await bert.refused("forbidden", edit("listItem", list, eggs, { checked: true }));
  await bert.has(list, milk, eggs);

  await anna.remove(list, bert);
  const wine = await anna.add(list, "Surprise");
  await bert.has();
  await bert.refused("forbidden", edit("listItem", list, eggs, { checked: true }));
  await bert.browser.call("GET", `/api/scopes/${list}/sharing`, 404);

  // Getting access back brings everything, not just what is new.
  await anna.join(bert, list, "viewer");
  await bert.has(list, milk, eggs, wine);
});

test("each role may do what it's for", async () => {
  const [anna, eva, vera, nobody] = await server.people("anna", "eva", "vera", "nobody");
  const list = await anna.start("list", "Food");
  await anna.join(eva, list, "editor");
  await anna.join(vera, list, "viewer");
  const members = `/api/scopes/${list}/members`;
  const added: string[] = [];
  for (const [who, writes, look] of [[eva, true, 200], [vera, false, 200], [nobody, false, 404]] as const) {
    const item = newId("item");
    assert.deepEqual(await who.sync(edit("listItem", list, item, { name: "Milk" })), [writes ? "" : "forbidden"]);
    if (writes) added.push(item);
    assert.deepEqual(await who.sync(edit("list", list, list, { deleted: true })), ["forbidden"]);
    const sharing = await who.browser.call<Sharing>("GET", `/api/scopes/${list}/sharing`, look);
    if (look === 200) assert.equal(sharing.members.length, 3);
    const refused = look === 200 ? 403 : 404;
    for (const role of ["owner", "editor", "viewer"]) await who.browser.call("PUT", `${members}/${who.id}`, refused, { role });
    await who.browser.call("DELETE", `${members}/${anna.id}`, refused);
    await who.browser.call("POST", `/api/scopes/${list}/invites`, refused, { role: "owner" });
  }
  await anna.setRole(list, eva, "boss", 400);
  await anna.browser.call("POST", `/api/scopes/${list}/invites`, 400, { role: "boss" });
  await anna.has(list, ...added);
  assert.equal(anna.scopes.get(list)!.role, "owner");
});

test("people can leave", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  await anna.join(bert, list, "viewer");
  await bert.remove(list, bert);
  await bert.has();
});

test("invitations work once, and not after they're taken back", async () => {
  const [anna, bert, cleo] = await server.people("anna", "bert", "cleo");
  const list = await anna.start("list", "Food");
  await bert.browser.call("POST", `/api/scopes/${list}/invites`, 404, { role: "editor" });
  const token = await anna.browser.invite(list);
  const accept = `/api/invites/${token}/accept`;
  assert.deepEqual(await bert.browser.call("GET", `/api/invites/${token}`, 200), { scope: list, type: "list", name: "Food", role: "editor", invitedBy: anna.browser.user.name });
  // Opening your own link doesn't use it up or change your role.
  await anna.browser.call("POST", accept, 200);
  await anna.sync();
  assert.equal(anna.scopes.get(list)!.role, "owner");
  await bert.browser.call("POST", accept, 200);
  await cleo.browser.call("POST", accept, 404);
  await cleo.has();

  const other = await anna.browser.invite(list);
  const sharing = await anna.browser.call<Sharing>("GET", `/api/scopes/${list}/sharing`, 200);
  assert.equal(sharing.invites.length, 1);
  const invite = `/api/scopes/${list}/invites/${sharing.invites[0]!.id}`;
  assert.deepEqual((await bert.browser.call<Sharing>("GET", `/api/scopes/${list}/sharing`, 200)).invites, [], "an editor sees invitations");
  await bert.browser.call("DELETE", invite, 403);
  await cleo.browser.call("DELETE", invite, 404);
  await anna.browser.call("DELETE", invite, 204);
  await cleo.browser.call("GET", `/api/invites/${other}`, 404);
  await cleo.browser.call("POST", `/api/invites/${other}/accept`, 404);
});

test("an invitation stops working when whoever made it leaves", async () => {
  const [anna, bert, cleo] = await server.people("anna", "bert", "cleo");
  const list = await anna.start("list", "Food");
  await anna.join(bert, list, "owner");
  const token = await bert.browser.invite(list);
  await anna.remove(list, bert);
  await cleo.browser.call("POST", `/api/invites/${token}/accept`, 404);
});

test("a list always has an owner", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  await anna.join(bert, list, "editor");
  await anna.remove(list, anna, 409);
  await anna.setRole(list, anna, "editor", 409);
  await anna.setRole(list, bert, "owner");
  await anna.remove(list, anna);
  await bert.sync();
  assert.equal(bert.scopes.get(list)!.role, "owner");
});

test("a household's lists are for everyone in it", async () => {
  const [anna, bert, cleo] = await server.people("anna", "bert", "cleo");
  const home = await anna.start("household", "Home");
  const list = newId("list");
  await anna.push(edit("list", list, list, { name: "Food" }, { household: home }));
  await anna.join(bert, home, "editor");
  await anna.join(cleo, home, "viewer");
  const milk = await bert.add(list, "Milk");
  await bert.has(home, list, milk);
  const seen = bert.scopes.get(list)!;
  assert.deepEqual([seen.role, seen.members, seen.households], ["editor", 3, [home]]);
  await cleo.refused("forbidden", edit("listItem", list, milk, { checked: true }));
  await cleo.has(home, list, milk);

  // Leaving the household takes its lists along, except those shared directly.
  await anna.join(cleo, list, "viewer");
  for (const who of [bert, cleo]) await who.remove(home, who);
  await bert.has();
  await cleo.has(list, milk);

  // Sharing with a household you aren't in isn't possible, in either way.
  const tools = await bert.start("list", "Tools");
  await bert.browser.call("PUT", `/api/scopes/${tools}/households/${home}`, 404, { role: "editor" });
  const junk = newId("list");
  await bert.push(edit("list", junk, junk, { name: "Junk" }, { household: home }));
  await anna.has(home, list, milk);
  await bert.has(tools, junk);
  await anna.browser.call("PUT", `/api/scopes/${home}/households/${home}`, 400, { role: "editor" });

  await anna.browser.call("DELETE", `/api/scopes/${list}/households/${home}`, 204);
  await anna.join(bert, home, "editor");
  await bert.has(home, tools, junk);
  // And back again, with a lower role than people have in the household.
  await anna.browser.call("PUT", `/api/scopes/${list}/households/${home}`, 204, { role: "viewer" });
  await bert.has(home, tools, junk, list, milk);
  assert.equal(bert.scopes.get(list)!.role, "viewer");
  await bert.refused("forbidden", edit("listItem", list, milk, { checked: true }));
});

test("a deleted household leaves people their own lists", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const home = await anna.start("household", "Home");
  await anna.join(bert, home, "editor");
  const list = newId("list");
  await anna.push(edit("list", list, list, { name: "Food" }, { household: home }));
  await bert.has(home, list);
  const updates = await bert.listen();
  await anna.push(edit("household", home, home, { deleted: true }));
  await updates.wants("a household that's gone");
  await bert.has();
  await anna.has(list);
  await anna.refused("forbidden", edit("household", home, home, { name: "Back" }));
});

test("devices hear about what they can see", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const [mine, tablet, phone] = await Promise.all([anna.listen(), anna.another().listen(), bert.listen()]);
  const list = await anna.start("list", "Food");
  await tablet.wants("the user's other device");
  await mine.quiet("the device that made the change");
  await phone.quiet("a list that isn't shared");

  await anna.join(bert, list, "editor");
  await phone.wants("getting access");
  await anna.add(list, "Milk");
  await phone.wants("a change to a shared list");
  await anna.setRole(list, bert, "viewer");
  await phone.wants("a new role");
  await anna.remove(list, bert);
  await phone.wants("losing access");
  await phone.settle();
  await anna.add(list, "Surprise");
  await phone.quiet("a list that isn't shared anymore");
});

test("invitations expire", async () => {
  const server = await Server.start();
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  const token = await anna.browser.invite(list);
  await server.ahead(7 * 24 * 3600 - 60);
  await bert.browser.call("GET", `/api/invites/${token}`, 200);
  await server.ahead(7 * 24 * 3600 + 60);
  await bert.browser.call("GET", `/api/invites/${token}`, 404);
  await bert.browser.call("POST", `/api/invites/${token}/accept`, 404);
  await bert.has();
});

test("live updates don't hold up a shutdown", { skip: worker && "Cloudflare ends them" }, async () => {
  const server = await Server.start();
  const [anna] = await server.people("anna");
  const updates = await anna.listen();
  const start = Date.now();
  await server.stop();
  await updates.ended;
  assert.ok(Date.now() - start < 5000);
});
