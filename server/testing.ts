// For tests of what an app's server answers by itself. They run it right here,
// with a database in memory. What all apps share is tested in tests/server,
// against real servers.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Clock, newDeviceId } from "../web/platform/sync/clock.ts";
import type { Fields, Op, SyncResponse } from "../web/platform/sync/protocol.ts";
import { Server, type App } from "./app.ts";
import { prefixOf, readConfig } from "./config.ts";
import { Problem } from "./mcp.ts";
import type { FetchPublic } from "./outside.ts";
import { openFile } from "./sqlite.ts";
import { memoryBytes, type Bytes } from "./uploads.ts";
import { createSession, signedInBy } from "./users.ts";

const ORIGIN = "https://app.example.com";

const refuse: FetchPublic = async () => assert.fail("this test doesn't make requests");

/** Starts an app that's in the folder apps/<id>. Settings are without the start of their names. bytes is where files go, or null for a server that has nowhere to keep them. */
export function start(app: App, settings: Record<string, string> = {}, { file = ":memory:", fetchPublic = refuse, bytes = memoryBytes() }: { file?: string; fetchPublic?: FetchPublic; bytes?: Bytes | null } = {}): Server {
  const folder = join(import.meta.dirname, "../apps", app.id, "server/migrations");
  const migrations = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort().map((name) => ({ name, sql: readFileSync(join(folder, name), "utf8") }));
  const all = Object.entries({ URL: ORIGIN, PASSKEYS: "on", ...settings }).map(([name, value]) => [`${prefixOf(app.id)}_${name}`, value]);
  return new Server(app, { files: { "index.html": "" }, migrations }, readConfig(app, Object.fromEntries(all)), openFile(file), fetchPublic, bytes ?? undefined);
}

/** Someone who uses the app, signed in or not. */
export class Person {
  readonly id: string;
  private readonly app: App;
  private readonly server: Server;
  private readonly headers: Record<string, string>;
  private readonly clock: Clock;

  constructor(app: App, server: Server, name?: string) {
    this.app = app;
    this.server = server;
    this.clock = new Clock(newDeviceId(), () => server.store.now());
    const user = name && signedInBy(server.store, "test", name, name, "");
    this.id = user ? user.id : "";
    this.headers = user ? { Cookie: `${app.id}_session=${createSession(server.store, user.id, 1e10)}` } : {};
  }

  request(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    return this.server.handle(new Request(ORIGIN + path, { method, headers: { ...this.headers, ...headers }, ...(body !== undefined && { body }) }));
  }

  /** Sends and gets JSON. */
  async call<T = unknown>(method: string, path: string, status: number, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const res = await this.request(method, path, body === undefined ? undefined : JSON.stringify(body), headers);
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path}: ${text}`);
    return (text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text) as T;
  }

  /** Makes edits, which have to be fine, and returns everything that the person can see. */
  async sync(...ops: Op[]): Promise<SyncResponse> {
    const res = await this.call<SyncResponse>("POST", "/api/sync", 200, { user: this.id, ops });
    assert.deepEqual(res.results, ops.map(() => ""));
    return res;
  }

  /** An edit, which also creates the scope if it's a root. */
  write(type: string, scope: string, id: string, fields: Fields): Op {
    return { type, scope, id, fields, stamp: this.clock.next(), ...(id === scope && { create: true }) };
  }

  /** Has an agent use a tool for this person, and returns the tool's answer. Throws a Problem with what the agent would read if it can't. */
  async use<T = unknown>(tool: string, args: object = {}): Promise<T> {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } });
    const res = await this.server.answerAgent(new Request(`${ORIGIN}/mcp`, { method: "POST", body }), this.id, this.app.tools!);
    const { result, error } = (await res.json()) as { result?: { content: [{ text: string }]; isError?: boolean }; error?: unknown };
    assert.ok(result, `${tool}: ${JSON.stringify(error)}`);
    const { text } = result.content[0];
    if (result.isError) throw new Problem(text);
    return JSON.parse(text) as T;
  }

  /** What a program gets with a backup token of this person. */
  async backup<T>(path = "/api/backup"): Promise<T> {
    const { token } = await this.call<{ token: string }>("POST", "/api/backup/tokens", 201);
    return this.call<T>("GET", path, 200, undefined, { Authorization: `Bearer ${token}` });
  }
}
