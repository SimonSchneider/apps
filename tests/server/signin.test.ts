import assert from "node:assert/strict";
import { test } from "node:test";
import { otherKey, type Answer } from "./provider.ts";
import { newId, Server } from "./server.ts";

const server = await Server.start();

test("people sign in with the login provider, and out", async () => {
  const name = newId("Anna");
  const anna = await server.login(name);
  assert.equal(anna.user.name, name);
  assert.equal(anna.user.email, `${name.toLowerCase()}@example.com`);
  assert.equal((await server.login(name)).user.id, anna.user.id, "a second login made a second user");
  const before = new Map(anna.cookies);
  await anna.call("POST", "/auth/logout", 204);
  assert.equal(anna.cookies.size, 0);
  // Also for whoever kept the cookie.
  for (const [cookie, value] of before) anna.cookies.set(cookie, value);
  await anna.call("GET", "/api/me", 401);
});

test("the provider may only tell who they are when asked", async () => {
  const name = newId("Berit");
  server.provider!.lies.set(name.toLowerCase(), ({ claims }) => {
    delete claims["name"];
    delete claims["email"];
  });
  assert.equal((await server.login(name)).user.name, name);
});

test("scripts and other websites don't get the session", async () => {
  const anna = server.browser();
  const callback = (await anna.visit("/auth/login", "anna", { until: "/auth/callback" })).headers.get("Location")!;
  const res = await anna.request("GET", callback.slice(server.url.length));
  const session = res.headers.getSetCookie().find((c) => c.startsWith("test_session="))!;
  assert.match(session, /; HttpOnly/i);
  assert.match(session, /; SameSite=Lax/i);
});

test("a login only works in the browser that started it", async () => {
  const [mallory, victim] = [server.browser(), server.browser()];
  const callback = (await mallory.visit("/auth/login", "mallory", { until: "/auth/callback" })).headers.get("Location")!.slice(server.url.length);
  await victim.call("GET", callback, 400);
  // Nor if they started one themselves.
  await victim.visit("/auth/login", "victim", { until: "/auth/callback" });
  await victim.call("GET", callback, 400);
  await victim.call("GET", "/api/me", 401);
});

test("a login works once", async () => {
  const anna = server.browser();
  const callback = (await anna.visit("/auth/login", "anna", { until: "/auth/callback" })).headers.get("Location")!.slice(server.url.length);
  const cookies = new Map(anna.cookies);
  await anna.call("GET", callback, 302);
  const again = server.browser();
  for (const [name, value] of cookies) again.cookies.set(name, value);
  await again.call("GET", callback, 502); // the provider refuses the code
  await again.call("GET", "/api/me", 401);
});

test("a login only leads to this site", async () => {
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)"]) {
    const res = await server.browser().visit(`/auth/login?return=${encodeURIComponent(bad)}`, "anna");
    assert.equal(res.url, `${server.url}/`, `return=${JSON.stringify(bad)}`);
  }
});

test("someone who refuses at the provider isn't signed in", async () => {
  const anna = server.browser();
  const callback = new URL((await anna.visit("/auth/login", "anna", { until: "/auth/callback" })).headers.get("Location")!);
  await anna.call("GET", `/auth/callback?error=access_denied&state=${callback.searchParams.get("state")}`, 403);
  await anna.call("GET", "/api/me", 401);
});

const lies: Record<string, (answer: Answer) => void> = {
  "signed by someone else": (a) => (a.key = otherKey),
  "not signed": (a) => ((a.header["alg"] = "none"), (a.signature = "")),
  "signed with what everybody knows": (a) => (a.header["alg"] = "HS256"),
  "from another provider": (a) => (a.claims["iss"] = "https://evil.example"),
  "for another app": (a) => (a.claims["aud"] = "another"),
  "that has expired": (a) => (a.claims["exp"] = Math.floor(Date.now() / 1000) - 3600),
  "for another login": (a) => (a.claims["nonce"] = "another"),
  "without a login": (a) => delete a.claims["nonce"],
  "that's about someone else than the profile": (a) => {
    delete a.claims["name"];
    delete a.claims["email"];
    a.userInfo = { ...a.userInfo, sub: "sub-someone-else" };
  },
};
for (const [what, lie] of Object.entries(lies)) {
  test(`an answer ${what} is refused`, async () => {
    const name = newId("liar");
    server.provider!.lies.set(name, lie);
    const browser = server.browser();
    assert.equal((await browser.visit("/auth/login", name)).status, 502);
    await browser.call("GET", "/api/me", 401);
  });
}

test("without signing in, there's nothing to see", async () => {
  const nobody = server.browser();
  for (const [method, path] of [
    ["GET", "/api/me"],
    ["GET", "/api/events"],
    ["POST", "/api/sync"],
    ["GET", "/api/scopes/list-aaa/sharing"],
    ["POST", "/api/scopes/list-aaa/invites"],
    ["DELETE", "/api/scopes/list-aaa/invites/x"],
    ["PUT", "/api/scopes/list-aaa/members/x"],
    ["DELETE", "/api/scopes/list-aaa/members/x"],
    ["PUT", "/api/scopes/list-aaa/households/x"],
    ["DELETE", "/api/scopes/list-aaa/households/x"],
    ["POST", "/api/invites"],
    ["GET", "/api/invites/x"],
    ["POST", "/api/invites/x/accept"],
    ["GET", "/api/backup"],
    ["GET", "/api/backup/tokens"],
    ["POST", "/api/backup/tokens"],
    ["DELETE", "/api/backup/tokens/x"],
  ] as const) await nobody.call(method, path, 401, method === "GET" ? undefined : {});
});

test("a made up session is no session", async () => {
  const anna = await server.login(newId("anna"));
  const [name, value] = [...anna.cookies].find(([name]) => name === "test_session")!;
  for (const other of ["x", value.toLowerCase(), value.slice(0, -1), `${value}x`]) {
    if (other === value) continue;
    anna.cookies.set(name, other);
    await anna.call("GET", "/api/me", 401);
  }
});

test("other websites can't act for someone", async () => {
  const anna = await server.login(newId("anna"));
  const headers: Record<string, string>[] = [
    { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
    { Origin: "https://evil.example" }, // older browsers
    { "Sec-Fetch-Site": "cross-site" },
  ];
  for (const from of headers) {
    for (const path of ["/auth/logout", "/api/sync", "/api/backup/tokens"]) {
      assert.equal((await anna.request("POST", path, { headers: from, body: {} })).status, 403, `${path} from ${JSON.stringify(from)}`);
    }
  }
  await anna.call("GET", "/api/me", 200);
  assert.equal((await anna.request("POST", "/auth/logout", { headers: { Origin: server.url, "Sec-Fetch-Site": "same-origin" } })).status, 204);
});

test("passkeys can be turned off", async () => {
  const nobody = server.browser();
  assert.deepEqual(await nobody.call("GET", "/auth/options", 200), { provider: true, passkeys: false, setup: false, agents: true });
  await nobody.call("POST", "/auth/passkeys/signin/challenge", 404);
});

test("an invitation says who it's from before anyone signs in, without passkeys too", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  const token = await anna.browser.invite(list, "viewer");
  const nobody = server.browser();
  // As much as with passkeys, and as someone who is signed in gets.
  const invitation = { scope: list, type: "list", name: "Food", role: "viewer", invitedBy: anna.browser.user.name };
  assert.deepEqual(await nobody.call("GET", `/auth/invites/${token}`, 200), invitation);
  assert.deepEqual(await bert.browser.call("GET", `/api/invites/${token}`, 200), invitation);
  assert.equal(nobody.cookies.size, 0);
  await nobody.call("GET", "/auth/invites/made-up", 404);
  await nobody.call("GET", `/auth/invites/${token.slice(0, -1)}`, 404);
  // Reading it doesn't use it up, and doesn't let anyone in.
  await nobody.call("GET", `/api/scopes/${list}/sharing`, 401);
  await nobody.call("POST", `/api/invites/${token}/accept`, 401, {});
  await bert.browser.call("POST", `/api/invites/${token}/accept`, 200);
  await nobody.call("GET", `/auth/invites/${token}`, 404);
});

test("a session ends", async () => {
  const server = await Server.start();
  const anna = await server.login("anna");
  await server.ahead(364 * 24 * 3600);
  await anna.call("GET", "/api/me", 200);
  await server.ahead(366 * 24 * 3600);
  await anna.call("GET", "/api/me", 401);
});
