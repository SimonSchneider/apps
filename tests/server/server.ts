// Runs the small app in the folder `app`, and has browsers and devices to use it
// with. The tests only know the server by its HTTP interface, so that they work
// for any implementation of it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Entity, Op, Rejection, SyncResponse } from "../../web/platform/sync/protocol.ts";
import { Device as PasskeyDevice, type Created } from "./passkey.ts";
import { clientId, clientSecret, Provider } from "./provider.ts";

/** Which server to test. The Go one is a binary, and the TypeScript one runs in "node", "bun" or "deno". */
export const runtime = process.env["E2E_RUNTIME"] ?? "go";
/** Whether to test the version for Cloudflare Workers instead. */
export const worker = !!process.env["E2E_WORKER"];

/** What a server with tools for AI agents says more about signing in. */
export const agents = runtime === "go" ? {} : { agents: true };

const COMMANDS: Record<string, string[]> = {
  go: ["build/test"],
  node: ["node", "build/server.js"],
  bun: ["bun", "build/server.js"],
  deno: ["deno", "run", "-A", "build/server.js"],
};

export const setupCode = "correct horse battery";

/** An id that nobody else in the shared database has. */
export const newId = (name: string): string => `${name}-${randomUUID().slice(0, 8)}`;

// Every test file is a process with ports of its own. They're below those that
// the system hands out, or one could be taken before the server gets it.
let nextPort = 10000 + (process.pid % 2000) * 10;

async function freePort(): Promise<number> {
  for (;;) {
    const port = nextPort++;
    if (port === 10080) continue; // fetch refuses it, as browsers do
    const probe = createServer().listen(port, "localhost");
    const free = await once(probe, "listening").then(() => true, () => false);
    if (!free) continue;
    probe.close();
    await once(probe, "close");
    return port;
  }
}

interface Options {
  /** Sign in with a login provider. On unless passkeys are. */
  provider?: boolean;
  passkeys?: boolean;
}

export class Server {
  readonly url: string;
  readonly provider: Provider | undefined;
  #settings: Record<string, string>;
  #folder = mkdtempSync(join(tmpdir(), "server-test-"));
  #process: ChildProcess | undefined;
  #log = "";

  private constructor(url: string, provider: Provider | undefined, settings: Record<string, string>) {
    this.url = url;
    this.provider = provider;
    this.#settings = settings;
  }

  /** Starts a server with an empty database, for all tests of a file. */
  static async start({ passkeys = false, provider = !passkeys }: Options = {}): Promise<Server> {
    const oidc = provider ? await Provider.start() : undefined;
    const server = new Server(`http://localhost:${await freePort()}`, oidc, {
      SESSION_TTL: `${365 * 24}h`, // longer than anything else that expires
      PASSKEYS: passkeys ? "on" : "off",
      ...(passkeys && { SETUP_CODE: setupCode }),
      ...(oidc && { OIDC_ISSUER: oidc.url, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: clientSecret }),
    });
    after(async () => {
      await server.stop();
      oidc?.stop();
      rmSync(server.#folder, { recursive: true, force: true });
    });
    await server.run();
    return server;
  }

  get #data(): string {
    return join(this.#folder, "data");
  }

  /** Starts it again after `stop`, with the data that it had. */
  async run(): Promise<void> {
    const { host, port } = new URL(this.url);
    const settings = Object.entries({ ...this.#settings, URL: this.url }).map(([name, value]) => [`TEST_${name}`, value]);
    const cwd = join(import.meta.dirname, runtime === "go" ? "app" : "app-ts");
    const [command, ...args] = COMMANDS[runtime]!;
    const options: SpawnOptions = { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] };
    const child = worker
      ? spawn(
          "../../../node_modules/.bin/wrangler",
          ["dev", "--port", port, "--inspector-port", "0", "--persist-to", this.#data, "--show-interactive-dev-session=false", ...settings.flatMap(([name, value]) => ["--var", `${name}:${value}`])],
          { ...options, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
        )
      : spawn(command!, args, { ...options, env: { ...process.env, ...Object.fromEntries(settings), TEST_ADDR: host, TEST_DB: this.#data } });
    this.#process = child;
    for (const stream of [child.stdout, child.stderr]) stream!.on("data", (text: Buffer) => (this.#log += text));
    for (let tries = 0; ; tries++) {
      if (child.exitCode !== null || tries > 1200) throw new Error(`the server didn't start:\n${this.#log}`);
      if (await fetch(`${this.url}/healthz`).then((res) => res.ok, () => false)) return;
      await sleep(50);
    }
  }

  /** Ends it the way a service manager would. */
  async stop(): Promise<void> {
    const child = this.#process;
    this.#process = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = once(child, "exit");
    process.kill(-child.pid!, "SIGTERM");
    const late = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), 8000);
    const [, signal] = await ended;
    clearTimeout(late);
    assert.notEqual(signal, "SIGKILL", `the server didn't stop:\n${this.#log}`);
  }

  /** Copies the data of a server that has stopped, for `restore`. */
  backUp(): void {
    this.#copy(this.#folder, `${this.#folder}-backup`);
    after(() => rmSync(`${this.#folder}-backup`, { recursive: true, force: true }));
  }

  restore(): void {
    this.#copy(`${this.#folder}-backup`, this.#folder);
  }

  #copy(from: string, to: string): void {
    assert.equal(this.#process, undefined, "the server is running");
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true });
  }

  /** Has the server's clock run ahead by this many seconds. */
  async ahead(seconds: number): Promise<void> {
    await this.browser().call("POST", "/test/clock", 204, { seconds });
  }

  /** A browser in which nobody is signed in. */
  browser(): Browser {
    return new Browser(this);
  }

  /** Someone who signed in through the login provider. */
  async login(name: string): Promise<Browser> {
    const browser = this.browser();
    const res = await browser.visit("/auth/login?return=/welcome", name);
    if (res.status !== 200) {
      // The page only says that it failed. The server's log says why, a moment later.
      const page = await res.text();
      await sleep(500);
      assert.fail(`signing in was answered with ${res.status}:\n${page}\nThe server's log:\n${this.#log}`);
    }
    assert.equal(res.url, `${this.url}/welcome`);
    browser.user = await browser.call("GET", "/api/me", 200);
    return browser;
  }

  /** Devices of several new people. */
  async people<const N extends string[]>(...names: N): Promise<{ [K in keyof N]: Device }> {
    return (await Promise.all(names.map(async (name) => new Device(await this.login(newId(name)))))) as { [K in keyof N]: Device };
  }
}

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface Challenged {
  challenge: string;
  site: string;
  user: User;
  known?: string[];
}

/** Makes requests as a browser would, with cookies of its own. */
export class Browser {
  readonly server: Server;
  readonly cookies = new Map<string, string>();
  user: User = { id: "", name: "", email: "" };

  constructor(server: Server) {
    this.server = server;
  }

  /** Makes one request, without following where it leads. */
  async request(method: string, path: string, { body, headers }: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
    const res = await fetch(this.server.url + path, {
      method,
      redirect: "manual",
      headers: { ...(this.cookies.size > 0 && { Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ") }), ...headers },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    for (const cookie of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
      if (/; *max-age=(0|-)/i.test(cookie) || !value) this.cookies.delete(name!);
      else this.cookies.set(name!, value);
    }
    return res;
  }

  /** Makes a request, checks the status, and returns the JSON of the answer. */
  async call<T>(method: string, path: string, status: number, body?: unknown): Promise<T> {
    const res = await this.request(method, path, { body });
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path} answered ${res.status} ${text}`);
    return (text && res.headers.get("Content-Type")?.includes("json") ? JSON.parse(text) : undefined) as T;
  }

  /** Opens a page, and follows where it leads. At the login provider, they say who they are. */
  async visit(path: string, user?: string, { until }: { until?: string } = {}): Promise<Response> {
    let url = new URL(path, this.server.url);
    for (let hops = 0; hops < 10; hops++) {
      if (until && url.pathname === until) return new Response(null, { headers: { Location: url.href } });
      let res: Response;
      if (url.origin === this.server.url) res = await this.request("GET", url.pathname + url.search);
      else {
        assert.equal(url.origin, this.server.provider?.url, `led to ${url}`);
        if (user) url.searchParams.set("user", user);
        res = await fetch(url, { redirect: "manual" });
      }
      const to = res.headers.get("Location");
      if (res.status < 300 || res.status >= 400 || !to) return res;
      await res.body?.cancel();
      url = new URL(to, url);
    }
    throw new Error("too many redirects");
  }

  /** Creates a passkey. `by` is what entitles them to it, as the web app sends it. */
  async create(passkey: PasskeyDevice, by: Record<string, string> = {}): Promise<{ scope?: string; type?: string }> {
    const { challenge, user } = await this.call<Challenged>("POST", "/auth/passkeys/challenge", 200, by);
    passkey.user = user.id;
    const joined = await this.call<{ scope?: string; type?: string }>("POST", "/auth/passkeys", 200, { ...passkey.create(challenge), name: "Phone" } satisfies Created & { name: string });
    this.user = await this.call("GET", "/api/me", 200);
    return joined;
  }

  /** Signs in with a passkey, or tries to. */
  async signIn(passkey: PasskeyDevice, status = 200): Promise<void> {
    const { challenge } = await this.call<Challenged>("POST", "/auth/passkeys/signin/challenge", 200);
    await this.call("POST", "/auth/passkeys/signin", status, passkey.use(challenge));
    if (status === 200) this.user = await this.call("GET", "/api/me", 200);
  }

  /** Makes an invitation, and returns its token. */
  async invite(scope: string, role = "editor"): Promise<string> {
    return (await this.call<{ token: string }>("POST", `/api/scopes/${scope}/invites`, 201, { role })).token;
  }
}

let lastEdit = Date.now() - 1000; // the server's own edits come after these

/** Makes an edit, a millisecond after the one before. */
export function edit(type: string, scope: string, id: string, fields: Op["fields"], more: Partial<Op> = {}): Op {
  const stamp = `${(++lastEdit).toString(16).padStart(12, "0")}0000-testtest`;
  return { type, scope, id, fields, stamp, ...(scope === id && !("deleted" in fields) && { create: true }), ...more };
}

/** The same edit, but made on another device. */
export const on = (device: string, op: Op): Op => ({ ...op, stamp: op.stamp.replace("testtest", device) });

/** A simplified web app, which remembers what the server sent. */
export class Device {
  readonly browser: Browser;
  /** What it's called in live updates. */
  readonly name = newId("device");
  cursors: Record<string, number> = {};
  readonly entities = new Map<string, Entity>();
  scopes = new Map<string, SyncResponse["scopes"][number]>();

  constructor(browser: Browser) {
    this.browser = browser;
  }

  get id(): string {
    return this.browser.user.id;
  }

  /** Another device of the same person, without any data. */
  another(): Device {
    return new Device(this.browser);
  }

  /** Sends edits, and takes in what's new. Returns why edits were rejected, or "". */
  async sync(...ops: Op[]): Promise<string[]> {
    const results: string[] = [];
    for (;;) {
      const res = await this.browser.call<SyncResponse>("POST", "/api/sync", 200, { user: this.id, device: this.name, ops, cursors: this.cursors });
      results.push(...res.results);
      this.scopes = new Map(res.scopes.map((s) => [s.id, s]));
      this.cursors = Object.fromEntries(res.scopes.map((s) => [s.id, s.cursor]));
      for (const [id, e] of this.entities) {
        if (this.scopes.get(e.scope)?.reset ?? true) this.entities.delete(id);
      }
      for (const e of res.changes) this.entities.set(e.id, e);
      if (!res.more) return results;
      ops = [];
    }
  }

  /** Sends edits that have to be accepted. */
  async push(...ops: Op[]): Promise<void> {
    assert.deepEqual(await this.sync(...ops), ops.map(() => ""));
  }

  /** Sends an edit that has to be rejected. */
  async refused(why: Exclude<Rejection, "">, op: Op): Promise<void> {
    assert.deepEqual(await this.sync(op), [why], JSON.stringify(op));
  }

  /** Syncs, and checks which entities the device then has. */
  async has(...ids: string[]): Promise<void> {
    await this.sync();
    const found = [...this.entities.values()].filter((e) => e.fields["deleted"] !== true).map((e) => e.id);
    assert.deepEqual(found.sort(), ids.sort());
  }

  field(id: string, name: string): unknown {
    return this.entities.get(id)?.fields[name];
  }

  /** The edits that couldn't be combined with others. */
  overwritten(): Entity[] {
    return [...this.entities.values()].filter((e) => e.type === "overwritten");
  }

  /** Creates something to share, called `name`. */
  async start(type: string, name: string): Promise<string> {
    const id = newId(type);
    await this.push(edit(type, id, id, { name }));
    return id;
  }

  async add(scope: string, name: string): Promise<string> {
    const id = newId("item");
    await this.push(edit("listItem", scope, id, { name }));
    return id;
  }

  /** Lets someone in, by way of an invitation. */
  async join(guest: Device, scope: string, role: string): Promise<void> {
    await guest.browser.call("POST", `/api/invites/${await this.browser.invite(scope, role)}/accept`, 200);
  }

  setRole(scope: string, member: Device, role: string, status = 204): Promise<unknown> {
    return this.browser.call("PUT", `/api/scopes/${scope}/members/${member.id}`, status, { role });
  }

  remove(scope: string, member: Device, status = 204): Promise<unknown> {
    return this.browser.call("DELETE", `/api/scopes/${scope}/members/${member.id}`, status);
  }

  async listen(): Promise<Updates> {
    const res = await this.browser.request("GET", `/api/events?device=${this.name}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("Content-Type")!, /^text\/event-stream/);
    const updates = new Updates(res.body!);
    await updates.connected;
    return updates;
  }
}

/** The live updates of a device. */
export class Updates {
  /** Settles when the stream has started, and when it has ended. */
  readonly connected: Promise<void>;
  readonly ended: Promise<void>;
  #waiting = 0;
  #arrived: () => void = () => {};

  constructor(body: ReadableStream<Uint8Array>) {
    const { promise, resolve: connected } = Promise.withResolvers<void>();
    this.connected = promise;
    this.ended = (async () => {
      let text = "";
      const decoder = new TextDecoder();
      try {
        for await (const chunk of body) {
          connected();
          const lines = (text + decoder.decode(chunk, { stream: true })).split("\n");
          text = lines.pop()!;
          for (const line of lines) {
            if (line !== "data: sync") continue;
            this.#waiting++;
            this.#arrived();
          }
        }
      } catch {
        // cut off, which is an end too
      }
    })();
  }

  /** Waits until there's something new. */
  async wants(what: string): Promise<void> {
    for (const end = Date.now() + 5000; this.#waiting === 0; ) {
      const left = end - Date.now();
      if (left <= 0) assert.fail(`no live update for ${what}`);
      let timer: NodeJS.Timeout;
      await new Promise<void>((done) => {
        this.#arrived = done;
        timer = setTimeout(done, left);
      }).finally(() => clearTimeout(timer));
    }
    this.#waiting = 0;
  }

  /** Forgets what is still coming. One change may be told more than once. */
  async settle(): Promise<void> {
    await sleep(200);
    this.#waiting = 0;
  }

  /** Checks that nothing comes. */
  async quiet(what: string): Promise<void> {
    await sleep(100);
    assert.equal(this.#waiting, 0, `a live update for ${what}`);
  }
}
