// How AI agents sign in and use tools. Only the TypeScript server shares this.
// In Go, Butterbean has its own.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { edit, newId, runtime, Server, type Browser, type Device } from "./server.ts";

const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const challenge = createHash("sha256").update(verifier).digest("base64url");
const registered = "http://localhost/callback";
const redirect = "http://localhost:3118/callback";

interface Tokens {
  access_token: string;
  refresh_token: string;
}
interface Answer {
  result: { protocolVersion?: string; resultType?: string; instructions?: string; tools?: { name: string; inputSchema: { type: string; additionalProperties: boolean } }[]; content?: { text: string }[]; isError?: boolean };
  error?: { code: number };
}

const shared = { skip: runtime === "go" && "the Go server doesn't share this" };
const server = await Server.start();

const register = async (...redirects: string[]) =>
  (await server.browser().call<{ client_id: string }>("POST", "/auth/agents/register", 201, { client_name: "Claude", redirect_uris: redirects })).client_id;
const ask = (client: string, to: string, more: Record<string, string> = {}) =>
  `?${new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: to, code_challenge: challenge, code_challenge_method: "S256", state: "s t", ...more })}`;
const token = async (form: Record<string, string>, status = 200): Promise<Tokens> => {
  const res = await fetch(`${server.url}/auth/agents/token`, { method: "POST", body: new URLSearchParams(form) });
  assert.equal(res.status, status);
  return (await res.json()) as Tokens;
};
const allow = async (user: Browser): Promise<Record<string, string>> => {
  const client_id = await register(registered);
  const to = new URL((await user.call<{ redirect: string }>("POST", `/api/agents/request${ask(client_id, redirect)}`, 200)).redirect);
  assert.equal(to.host, "localhost:3118");
  assert.equal(to.searchParams.get("state"), "s t");
  assert.equal(to.searchParams.get("iss"), server.url);
  return { grant_type: "authorization_code", code: to.searchParams.get("code")!, client_id, redirect_uri: redirect, code_verifier: verifier };
};
const post = async (access: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; answer: Answer; headers: Headers }> => {
  const res = await fetch(`${server.url}/mcp`, { method: "POST", headers: { ...(access && { Authorization: `Bearer ${access}` }), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, answer: text && JSON.parse(text), headers: res.headers };
};
/** Returns what a tool answers, or the text of a problem. */
const use = async <T>(access: string, name: string, args: unknown): Promise<T | string> => {
  const { status, answer } = await post(access, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  assert.equal(status, 200);
  const text = answer.result.content![0]!.text;
  return answer.result.isError ? text : (JSON.parse(text) as T);
};
const connect = async (user: Device): Promise<string> => (await token(await allow(user.browser))).access_token;

test("an agent finds out where to sign in", shared, async () => {
  const { status, headers } = await post("", { jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(status, 401);
  const at = /^Bearer resource_metadata="([^"]+)"$/.exec(headers.get("WWW-Authenticate")!)![1]!;
  const resource = (await (await fetch(at)).json()) as Record<string, unknown>;
  assert.equal(resource["resource"], `${server.url}/mcp`);
  assert.deepEqual(resource["authorization_servers"], [server.url]);
  const metadata = await server.browser().call<Record<string, unknown>>("GET", "/.well-known/oauth-authorization-server", 200);
  assert.equal(metadata["issuer"], server.url);
  assert.equal(metadata["authorization_endpoint"], `${server.url}/connect`);
});

test("the user sees who is asking", shared, async () => {
  const [anna] = await server.people("anna");
  const query = ask(await register(registered), redirect);
  const asked = await anna.browser.call<Record<string, unknown>>("GET", `/api/agents/request${query}`, 200);
  assert.deepEqual({ ...asked, deny: "" }, { name: "Claude", host: "localhost", local: true, deny: "", user: anna.browser.user.name });
  assert.equal(new URL(asked["deny"] as string).searchParams.get("error"), "access_denied");
  await server.browser().call("GET", `/api/agents/request${query}`, 401);
});

test("an answer only goes where the agent registered", shared, async () => {
  for (const bad of ["javascript:alert(1)", "http://evil.example/", "https://a@evil.example/", "/here", "https://evil.example/#x"]) {
    await server.browser().call("POST", "/auth/agents/register", 400, { redirect_uris: [bad] });
  }
  const [anna] = await server.people("anna");
  const id = await register("https://claude.example/callback", "http://127.0.0.1/callback");
  const cases: [number, Record<string, string>][] = [
    [200, {}],
    [200, { resource: `${server.url}/mcp` }],
    [200, { redirect_uri: "http://127.0.0.1:99/callback" }],
    [400, { redirect_uri: "https://claude.example:99/callback" }],
    [400, { redirect_uri: "https://evil.example/callback" }],
    [400, { redirect_uri: "http://localhost/callback" }],
    [400, { resource: "https://other.example/mcp" }],
    [400, { code_challenge_method: "plain" }],
    [400, { client_id: "nonsense" }],
  ];
  for (const [status, more] of cases) await anna.browser.call("POST", `/api/agents/request${ask(id, "https://claude.example/callback", more)}`, status);
});

test("a code works once, for who asked for it", shared, async () => {
  const [anna] = await server.people("anna");
  await token({ ...(await allow(anna.browser)), code_verifier: "another" }, 400);
  await token({ ...(await allow(anna.browser)), redirect_uri: registered }, 400);
  await token({ ...(await allow(anna.browser)), client_id: await register("https://other.example/") }, 400);
  const form = await allow(anna.browser);
  await token(form);
  await token(form, 400);
});

test("a refresh token that was copied ends the access", shared, async () => {
  const [anna] = await server.people("anna");
  const form = await allow(anna.browser);
  const refresh = (refresh_token: string, status = 200) => token({ grant_type: "refresh_token", refresh_token, client_id: form["client_id"]! }, status);
  const one = await token(form);
  const two = await refresh(one.refresh_token);
  assert.equal((await post(one.access_token, {})).status, 401);
  await refresh(one.refresh_token, 400); // two requests at once
  const three = await refresh(two.refresh_token);
  await server.ahead(3600 + 60);
  assert.equal((await post(three.access_token, {})).status, 401, "after an hour");
  await refresh(two.refresh_token, 400);
  await refresh(three.refresh_token, 400);
  await server.ahead(0);
});

test("an agent sees and changes what its user can", shared, async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const list = await anna.start("list", "Food");
  const milk = await anna.add(list, "Milk");
  const gone = await anna.add(list, "Gone");
  await anna.push(edit("listItem", list, gone, { deleted: true }));
  await bert.add(await bert.start("list", "Secret"), "Secret");
  const agent = await connect(anna);
  assert.deepEqual(await use(agent, "list_items", {}), [{ id: milk, name: "Milk", scope: list }]);

  const updates = await anna.listen();
  await updates.settle();
  assert.deepEqual(await use(agent, "add_items", { list, names: ["Eggs"], try: true }), ["Milk", "Eggs"]);
  await updates.quiet("something that was only tried");
  await use(agent, "add_items", { list, names: ["Bread", "Salt"] });
  await updates.wants("an agent's edit");
  await anna.sync();
  const names = [...anna.entities.values()].filter((e) => e.type === "listItem" && !e.fields["deleted"]).map((e) => e.fields["name"]);
  assert.deepEqual(names.sort(), ["Bread", "Milk", "Salt"]);

  // Someone who may only look has an agent that may only look.
  await anna.join(bert, list, "viewer");
  const other = await connect(bert);
  assert.match((await use<string>(other, "add_items", { list, names: ["Beer"] })) as string, /not change/);
  assert.equal(((await use(other, "list_items", {})) as unknown[]).length, 4);
});

test("a tool only gets what it asked for", shared, async () => {
  const [anna] = await server.people("anna");
  const list = await anna.start("list", "Food");
  const agent = await connect(anna);
  for (const [args, why] of [
    [{ list }, /names is missing/],
    [{ list, names: "Eggs" }, /names must be of type array/],
    [{ list, names: [1] }, /names\[0\] must be of type string/],
    [{ list, names: ["Something long"] }, /longer/],
    [{ list, names: ["a", "b", "c", "d"] }, /more than 3/],
    [{ list, names: [], nmaes: [] }, /nmaes/],
    [{ list, names: [], constructor: 1 }, /constructor/],
    [[], /of type object/],
    [{ list: newId("list"), names: ["Eggs"] }, /no such list/],
  ] as const) assert.match((await use<string>(agent, "add_items", args)) as string, why);
  await anna.has(list);
});

test("an agent's token is for its tools only, and ends when it's removed", shared, async () => {
  const [anna, bert] = await server.people("anna", "bert");
  const agent = await connect(anna);
  assert.equal((await server.browser().request("GET", "/api/me", { headers: { Authorization: `Bearer ${agent}` } })).status, 401);
  const [known, ...others] = await anna.browser.call<{ id: string; name: string }[]>("GET", "/api/agents", 200);
  assert.equal(known!.name, "Claude");
  assert.equal(others.length, 0);
  await bert.browser.call("DELETE", `/api/agents/${known!.id}`, 204);
  assert.equal((await post(agent, {})).status, 400);
  await anna.browser.call("DELETE", `/api/agents/${known!.id}`, 204);
  assert.equal((await post(agent, {})).status, 401);
});

test("old and new versions of the protocol work", shared, async () => {
  const [anna] = await server.people("anna");
  const agent = await connect(anna);
  const old = (method: string, params = {}) => ({ jsonrpc: "2.0", id: 1, method, params });
  const modern = (method: string, version = "2026-07-28") => old(method, { _meta: { "io.modelcontextprotocol/protocolVersion": version } });
  const headers = (method: string, version = "2026-07-28") => ({ "MCP-Protocol-Version": version, "Mcp-Method": method });
  const cases: [string, unknown, Record<string, string>, status: number, code?: number][] = [
    ["initialize", old("initialize", { protocolVersion: "2025-06-18" }), {}, 200],
    ["initialized", { jsonrpc: "2.0", method: "notifications/initialized" }, {}, 202],
    ["old list", old("tools/list"), { "MCP-Protocol-Version": "2025-06-18" }, 200],
    ["old unknown method", old("resources/list"), {}, 200, -32601],
    ["discover", modern("server/discover"), headers("server/discover"), 200],
    ["new list", modern("tools/list"), headers("tools/list"), 200],
    ["new unknown method", modern("ping"), headers("ping"), 404, -32601],
    ["future version", modern("tools/list", "2030-01-01"), headers("tools/list", "2030-01-01"), 400, -32022],
    ["other method in header", modern("tools/list"), headers("tools/call"), 400, -32020],
    ["no headers", modern("tools/list"), {}, 400, -32020],
    ["several at once", "[]", {}, 400, -32600],
    ["not JSON", "{", {}, 400, -32700],
  ];
  for (const [name, body, more, status, code] of cases) {
    const got = await post(agent, body, more);
    assert.equal(got.status, status, name);
    assert.equal(got.answer && got.answer.error?.code, status === 202 ? "" : code, name);
    if (name === "initialize") assert.equal(got.answer.result.protocolVersion, "2025-06-18");
    if (!name.endsWith("list")) continue;
    assert.equal(got.answer.result.resultType, name === "new list" ? "complete" : undefined);
    assert.deepEqual(got.answer.result.tools!.map((t) => [t.name, t.inputSchema.type, t.inputSchema.additionalProperties]), [["list_items", "object", false], ["add_items", "object", false]]);
  }
  assert.equal((await fetch(`${server.url}/mcp`, { headers: { Authorization: `Bearer ${agent}` } })).status, 405);
});
