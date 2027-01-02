import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { test } from "node:test";
import { Device as Passkey, rs256, type Created, type Used } from "./passkey.ts";
import { appleApp, Device, newId, Server, setupCode, type Browser, type Challenged } from "./server.ts";

const minute = 60;

// The first account can be made once, so this comes first, and the other tests
// are about people whom Anna invites.
const server = await Server.start({ passkeys: true });
const anna = server.browser();
const phone = new Passkey(server.url);

const challenge = (browser: Browser, by: Record<string, string>, status = 200): Promise<Challenged> => browser.call("POST", "/auth/passkeys/challenge", status, by);
const answer = (browser: Browser, created: Created, status: number): Promise<unknown> => browser.call("POST", "/auth/passkeys", status, { ...created, name: "Phone" });

/** Someone with an account of their own. */
async function join(name: string): Promise<{ browser: Browser; passkey: Passkey }> {
  const { token } = await anna.call<{ token: string }>("POST", "/api/invites", 201);
  const browser = server.browser();
  const passkey = new Passkey(server.url);
  await browser.create(passkey, { invite: token, name });
  return { browser, passkey };
}

test("the first account takes the setup code, which works once", async () => {
  assert.deepEqual(await anna.call("GET", "/auth/options", 200), { provider: false, passkeys: true, setup: true, agents: true });
  await challenge(anna, { setup: "wrong", name: "Anna" }, 422);
  // The server says why in the language that someone reads, or chose in the app, if the app has it.
  const refused = async (headers: Record<string, string>) => (await (await anna.request("POST", "/auth/passkeys/challenge", { body: { setup: "wrong", name: "Anna" }, headers })).json()).error;
  assert.equal(await refused({ "Accept-Language": "sv-SE,en;q=0.5" }), "fel startkod");
  assert.equal(await refused({ "Accept-Language": "en-US,sv;q=0.5" }), "wrong setup code");
  assert.equal(await refused({ "Accept-Language": "fi" }), "wrong setup code");
  assert.equal(await refused({ "Accept-Language": "en-US", Cookie: "test_language=sv" }), "fel startkod");
  await challenge(anna, { setup: setupCode, name: "  " }, 400);
  await challenge(anna, { name: "Anna" }, 401);
  const mallory = server.browser();
  const late = await challenge(mallory, { setup: setupCode, name: "Mallory" });
  await anna.create(phone, { setup: setupCode, name: " Anna " });
  assert.equal(anna.user.name, "Anna");
  await answer(mallory, new Passkey(server.url).create(late.challenge), 422);
  await challenge(mallory, { setup: setupCode, name: "Mallory" }, 404);
  assert.deepEqual(await anna.call("GET", "/auth/options", 200), { provider: false, passkeys: true, setup: false, agents: true });
});

test("there's no login provider", async () => {
  await server.browser().call("GET", "/auth/login", 404);
  await server.browser().call("GET", "/auth/callback", 404);
});

test("Apple is told which apps for iPhone may use the passkeys", async () => {
  const res = await server.browser().request("GET", "/.well-known/apple-app-site-association");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "application/json");
  assert.deepEqual(await res.json(), { webcredentials: { apps: [appleApp] } });
});

test("signing in takes the passkey", async () => {
  const again = server.browser();
  await again.signIn(phone);
  assert.deepEqual(again.user, anna.user);
  await server.browser().signIn(new Passkey(server.url), 422);
  const thief = new Passkey(server.url);
  thief.id = phone.id;
  await server.browser().signIn(thief, 422);
});

test("keys of Windows work too", async () => {
  const { token } = await anna.call<{ token: string }>("POST", "/api/invites", 201);
  const windows = new Passkey(server.url, rs256());
  const bert = server.browser();
  await bert.create(windows, { invite: token, name: "Bert" });
  const again = server.browser();
  await again.signIn(windows);
  assert.equal(again.user.id, bert.user.id);
});

test("an answer works once", async () => {
  const { challenge } = await server.browser().call<Challenged>("POST", "/auth/passkeys/signin/challenge", 200);
  const used = phone.use(challenge);
  await server.browser().call("POST", "/auth/passkeys/signin", 200, used);
  await server.browser().call("POST", "/auth/passkeys/signin", 422, used);
});

test("a passkey only signs in whom it was made for", async () => {
  const { passkey } = await join("Bert");
  passkey.user = anna.user.id;
  await server.browser().signIn(passkey, 422);
});

const curve = generateKeyPairSync("ec", { namedCurve: "P-384" });
const small = generateKeyPairSync("rsa", { modulusLength: 1024 });

const badlyCreated: Record<string, (device: Passkey, challenge: string) => Created> = {
  "to a challenge that isn't ours": (d) => d.create("another"),
  "without a challenge": (d) => d.create(""),
  "to signing in": (d, c) => ({ ...d.create(c), clientData: d.use(c).clientData }),
  "from another website": (d, c) => ((d.origin = "https://evil.example"), d.create(c)),
  "from another port": (d, c) => ((d.origin = "http://localhost:1"), d.create(c)),
  "from inside another website": (d, c) => ((d.crossOrigin = true), d.create(c)),
  "for another site": (d, c) => ((d.site = "evil.example"), d.create(c)),
  "without a check of the person": (d, c) => ((d.flags = 1), d.create(c)),
  "with nobody there": (d, c) => ((d.flags = 4), d.create(c)),
  "with another id": (d, c) => ({ ...d.create(c), id: randomBytes(26).toString("base64url") }),
  "with a short id": (d, c) => ((d.id = Buffer.from("short")), d.create(c)),
  "without a new passkey": (d, c) => ({ ...d.create(c), authenticatorData: d.use(c).authenticatorData }),
  "that's cut off": (d, c) => ({ ...d.create(c), authenticatorData: d.create(c).authenticatorData.slice(0, 80) }),
  "without data": () => ({ id: "", clientData: "", authenticatorData: "", publicKey: "" }),
  "with something else than a key": (d, c) => ({ ...d.create(c), publicKey: Buffer.from("key").toString("base64url") }),
  "with a kind of key we didn't ask for": (d, c) => ((d.keys = curve), d.create(c)),
  "with a weak key": (d, c) => ((d.keys = small), d.create(c)),
};
for (const [what, lie] of Object.entries(badlyCreated)) {
  test(`a new passkey is refused: an answer ${what}`, async () => {
    const nobody = server.browser();
    const { token } = await anna.call<{ token: string }>("POST", "/api/invites", 201);
    const asked = await challenge(nobody, { invite: token, name: "Mallory" });
    await answer(nobody, lie(new Passkey(server.url), asked.challenge), 422);
    await nobody.call("GET", "/api/me", 401);
  });
}

const badlyUsed: Record<string, (device: Passkey, challenge: string) => Used> = {
  "to a challenge that isn't ours": (d) => d.use("another"),
  "without a challenge": (d) => d.use(""),
  "to creating one": (d, c) => ({ ...d.use(c), clientData: d.create(c).clientData }),
  "from another website": (d, c) => ((d.origin = "https://evil.example"), d.use(c)),
  "from inside another website": (d, c) => ((d.crossOrigin = true), d.use(c)),
  "for another site": (d, c) => ((d.site = "evil.example"), d.use(c)),
  "without a check of the person": (d, c) => ((d.flags = 1), d.use(c)),
  "with nobody there": (d, c) => ((d.flags = 4), d.use(c)),
  "with another key": (d, c) => ((d.keys = new Passkey(server.url).keys), d.use(c)),
  "that was changed after signing": (d, c) => {
    const used = d.use(c);
    const data = Buffer.from(used.authenticatorData, "base64url");
    data[32]! |= 8;
    return { ...used, authenticatorData: data.toString("base64url") };
  },
  "without a signature": (d, c) => ({ ...d.use(c), signature: "" }),
  "without data": () => ({ id: "", clientData: "", authenticatorData: "", signature: "", user: "" }),
};
for (const [what, lie] of Object.entries(badlyUsed)) {
  test(`signing in is refused: an answer ${what}`, async () => {
    const { browser, passkey } = await join("Bert");
    const nobody = server.browser();
    const { challenge } = await nobody.call<Challenged>("POST", "/auth/passkeys/signin/challenge", 200);
    const { keys, origin, site, flags, crossOrigin } = passkey;
    await nobody.call("POST", "/auth/passkeys/signin", 422, lie(passkey, challenge));
    await nobody.call("GET", "/api/me", 401);
    // It was about the answer, not the passkey.
    Object.assign(passkey, { keys, origin, site, flags, crossOrigin });
    await nobody.signIn(passkey);
    assert.equal(nobody.user.id, browser.user.id);
  });
}

test("a challenge is for one purpose", async () => {
  const nobody = server.browser();
  const signIn = await nobody.call<Challenged>("POST", "/auth/passkeys/signin/challenge", 200);
  await answer(nobody, new Passkey(server.url).create(signIn.challenge), 422);
  const { token } = await anna.call<{ token: string }>("POST", "/api/invites", 201);
  const joining = await challenge(nobody, { invite: token, name: "Mallory" });
  await nobody.call("POST", "/auth/passkeys/signin", 422, phone.use(joining.challenge));
});

test("an invitation makes one account, and lets it in", async () => {
  const tablet = new Device(anna);
  const list = await tablet.start("list", "Food");
  const updates = await tablet.listen();
  const token = await anna.invite(list);
  const bert = server.browser();
  assert.deepEqual(await bert.call("GET", `/auth/invites/${token}`, 200), { scope: list, type: "list", name: "Food", role: "editor", invitedBy: "Anna" });
  const carl = server.browser();
  const late = await challenge(carl, { invite: token, name: "Carl" });
  const joined = await bert.create(new Passkey(server.url), { invite: token, name: "Bert" });
  assert.equal(joined.scope, list);
  assert.equal(joined.type, "list");
  await updates.wants("someone joining");
  const device = new Device(bert);
  await device.has(list);
  assert.equal(device.scopes.get(list)!.role, "editor");
  await answer(carl, new Passkey(server.url).create(late.challenge), 422);
  await carl.call("GET", `/auth/invites/${token}`, 404);
  await challenge(carl, { invite: "made up", name: "Carl" }, 404);
});

test("people have several passkeys, but always one", async () => {
  const { browser: bert, passkey: first } = await join("Bert");
  const ids = async (): Promise<string[]> => (await bert.call<{ id: string }[]>("GET", "/auth/passkeys", 200)).map((p) => p.id);
  const path = (p: Passkey): string => `/auth/passkeys/${p.id.toString("base64url")}`;
  await bert.call("DELETE", path(first), 422);
  assert.equal((await ids()).length, 1);

  // Another one, on a device that's signed in.
  const laptop = new Passkey(server.url);
  await bert.create(laptop);
  assert.equal((await ids()).length, 2);
  let asked = await challenge(bert, {});
  assert.deepEqual(asked.known?.sort(), [first, laptop].map((p) => p.id.toString("base64url")).sort());
  const tablet = new Passkey(server.url);
  await answer(server.browser(), tablet.create(asked.challenge), 422); // by someone else
  asked = await challenge(bert, {});
  await answer(bert, laptop.create(asked.challenge), 400); // it exists

  // And one on a device that isn't, by a link that works once.
  await server.browser().call("POST", "/auth/links", 401);
  let link = await bert.call<{ token: string }>("POST", "/auth/links", 200);
  const other = server.browser();
  assert.deepEqual(await other.call("GET", `/auth/links/${link.token}`, 200), { name: "Bert" });
  await other.create(tablet, { link: link.token });
  assert.deepEqual(other.user, bert.user);
  await server.browser().call("GET", `/auth/links/${link.token}`, 404);
  await challenge(server.browser(), { link: link.token }, 404);
  assert.equal((await ids()).length, 3);

  // Removing one signs out what used it, and nothing else. A link that it made
  // just before is no way back in.
  link = await other.call("POST", "/auth/links", 200);
  await bert.call("DELETE", path(tablet), 204);
  await other.call("GET", "/api/me", 401);
  await other.call("GET", `/auth/links/${link.token}`, 404);
  await other.signIn(tablet, 422);
  assert.equal((await ids()).length, 2);
});

test("a passkey has a name, also if the device doesn't say one", async () => {
  const { browser: bert } = await join("Bert");
  const { challenge: text } = await challenge(bert, {});
  await bert.call("POST", "/auth/passkeys", 200, { ...new Passkey(server.url).create(text), name: " " });
  const names = (await bert.call<{ name: string }[]>("GET", "/auth/passkeys", 200)).map((p) => p.name);
  assert.deepEqual(names.sort(), ["Passkey", "Phone"]);
});

test("other people's passkeys are out of reach", async () => {
  const { browser: bert } = await join("Bert");
  const path = `/auth/passkeys/${phone.id.toString("base64url")}`;
  await bert.call("DELETE", path, 404);
  await server.browser().call("DELETE", path, 401);
  await server.browser().call("GET", "/auth/passkeys", 401);
  await server.browser().signIn(phone);
});

test("passkeys work next to a login provider", async () => {
  const server = await Server.start({ passkeys: true, provider: true });
  const anna = await server.login("Anna");
  const passkey = new Passkey(server.url);
  await anna.create(passkey);
  const again = server.browser();
  await again.signIn(passkey);
  assert.deepEqual(again.user, anna.user);
  assert.equal(again.user.email, "anna@example.com");
  // The provider still lets them in, so this isn't the only way.
  await anna.call("DELETE", `/auth/passkeys/${passkey.id.toString("base64url")}`, 204);
  await anna.call("GET", "/api/me", 200);
});

test("challenges, links and invitations to an account expire", async () => {
  const server = await Server.start({ passkeys: true });
  const [anna, passkey] = [server.browser(), new Passkey(server.url)];
  await anna.create(passkey, { setup: setupCode, name: "Anna" });
  const mine = await challenge(anna, {});
  const signIn = await anna.call<Challenged>("POST", "/auth/passkeys/signin/challenge", 200);
  const link = await anna.call<{ token: string }>("POST", "/auth/links", 200);
  const invite = await anna.call<{ token: string }>("POST", "/api/invites", 201);

  await server.ahead(5 * minute);
  await answer(anna, new Passkey(server.url).create(mine.challenge), 422);
  await server.browser().call("POST", "/auth/passkeys/signin", 422, passkey.use(signIn.challenge));
  await anna.call("GET", `/auth/links/${link.token}`, 200);
  await server.ahead(10 * minute);
  await anna.call("GET", `/auth/links/${link.token}`, 404);
  await challenge(server.browser(), { link: link.token }, 404);

  await server.browser().call("GET", `/auth/invites/${invite.token}`, 200);
  await server.ahead(7 * 24 * 60 * minute + minute);
  await server.browser().call("GET", `/auth/invites/${invite.token}`, 404);
  await challenge(server.browser(), { invite: invite.token, name: newId("late") }, 404);
});
