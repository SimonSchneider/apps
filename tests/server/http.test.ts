import assert from "node:assert/strict";
import { test } from "node:test";
import { edit, newId, Server } from "./server.ts";

const server = await Server.start();

const immutable = "public, max-age=31536000, immutable";
const files: [path: string, status: number, cache: string | null, body: string][] = [
  ["/", 200, "no-cache", "<title>app</title>"],
  ["/lists/abc", 200, "no-cache", "<title>app</title>"],
  ["/assets/app-1.js", 200, immutable, "js"],
  ["/assets/app-old.js", 404, "no-cache", "404 page not found\n"],
  ["/api/nope", 404, null, '{"error":"not found"}\n'],
  ["/auth/nope", 404, null, '{"error":"not found"}\n'],
];
for (const [path, status, cache, body] of files) {
  test(`${path} answers ${status}`, async () => {
    const res = await server.browser().request("GET", path);
    assert.deepEqual([res.status, res.headers.get("Cache-Control"), await res.text()], [status, cache, body]);
    const policy = res.headers.get("Content-Security-Policy")!;
    for (const part of ["default-src 'self'", "img-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"]) assert.ok(policy.includes(part), policy);
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(res.headers.get("Referrer-Policy"), "same-origin");
  });
}

test("what's about someone isn't cached", async () => {
  const anna = await server.login(newId("anna"));
  assert.equal((await anna.request("GET", "/api/me")).headers.get("Cache-Control"), "no-store");
});

test("a request can't be too large", async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const body = JSON.stringify({ user: anna.id, device: anna.name, cursors: {}, ops: [edit("listItem", list, newId("item"), { name: "x".repeat(10 << 20) })] });
  const res = await anna.browser.request("POST", "/api/sync", { body }).catch(() => undefined); // it may hang up
  assert.ok(!res || res.status === 400 || res.status === 413, `${res?.status}`);
  await anna.has(list);
});

test("a backup has what its maker sees, and its token does nothing else", async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  const milk = await anna.add(list, "Milk");
  await bert.start("list", "Secret");
  const { token } = await anna.browser.call<{ token: string }>("POST", "/api/backup/tokens", 201);
  const get = (path: string, authorization?: string): Promise<Response> => server.browser().request("GET", path, authorization === undefined ? {} : { headers: { Authorization: authorization } });
  const backup = async () => {
    const res = await get("/api/backup", `Bearer ${token}`);
    assert.equal(res.status, 200);
    return (await res.json()) as { user: string; entities: { id: string; fields: unknown }[] };
  };
  const { user, entities } = await backup();
  assert.equal(user, anna.id);
  assert.deepEqual(entities.map((e) => [e.id, e.fields]), [[list, { name: "Food" }], [milk, { name: "Milk" }]]);

  for (const path of ["/api/me", "/api/backup/tokens"]) assert.equal((await get(path, `Bearer ${token}`)).status, 401, path);
  for (const other of [undefined, "Bearer", "Bearer ", "Bearer nope", "Basic nope", `Basic ${token}`]) assert.equal((await get("/api/backup", other)).status, 401, other);

  const tokens = await anna.browser.call<{ id: string }[]>("GET", "/api/backup/tokens", 200);
  assert.equal(tokens.length, 1);
  assert.ok(!JSON.stringify(tokens).includes(token), "the list has the token itself");
  await bert.browser.request("DELETE", `/api/backup/tokens/${tokens[0]!.id}`);
  await backup(); // still works
  await anna.browser.call("DELETE", `/api/backup/tokens/${tokens[0]!.id}`, 204);
  assert.equal((await get("/api/backup", `Bearer ${token}`)).status, 401);
});
