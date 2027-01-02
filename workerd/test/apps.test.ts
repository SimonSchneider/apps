// Runs all apps in one workerd, as people do at home. `make -C workerd test`
// builds them first.
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { clientId, clientSecret, Provider } from "../../tests/server/provider.ts";
import { Browser, edit, newId, type Server } from "../../tests/server/server.ts";

const run = join(import.meta.dirname, "../apps");
const folder = mkdtempSync(join(tmpdir(), "workerd-"));
const setupCode = "correct horse battery";
let env: NodeJS.ProcessEnv;
let port: number;
let running: ChildProcess | undefined;
let log = "";
let provider: Provider;

const apps = (...args: string[]): string => execFileSync(run, args, { env, encoding: "utf8", stdio: "pipe" });

async function start(): Promise<void> {
  const child = (running = spawn(run, { env, stdio: ["ignore", "pipe", "pipe"] }));
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (text: Buffer) => (log += text));
  for (let tries = 0; !(await answers()); tries++) {
    assert.ok(child.exitCode === null && tries < 200, `it didn't start:\n${log}`);
    await sleep(50);
  }
}

const answers = (): Promise<boolean> => fetch(`http://127.0.0.1:${port}/healthz`).then((res) => res.ok, () => false);

async function stop(): Promise<void> {
  const child = running;
  running = undefined;
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  const late = setTimeout(() => assert.fail(`it didn't stop:\n${log}`), 8000);
  const [code] = await once(child, "exit");
  clearTimeout(late);
  assert.equal(code, 0);
}

/** A request with another name in the header Host, as a proxy passes it on. */
async function ask(host: string, path: string): Promise<{ status: number; text: string }> {
  const [res] = await once(get({ host: "127.0.0.1", port, path, headers: { Host: host } }), "response");
  return { status: res.statusCode, text: Buffer.concat(await res.toArray()).toString() };
}

before(async () => {
  provider = await Provider.start(); // at a private address
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  port = (probe.address() as { port: number }).port;
  probe.close();
  env = {
    PATH: process.env["PATH"],
    APPS_DATA: join(folder, "data"),
    APPS_ADDR: `127.0.0.1:${port}`,
    BUTTERBEAN_URL: `http://localhost:${port}`,
    BUTTERBEAN_OFFERS: "off",
    BUTTERBEAN_OIDC_ISSUER: provider.url,
    BUTTERBEAN_OIDC_CLIENT_ID: clientId,
    BUTTERBEAN_OIDC_CLIENT_SECRET: clientSecret,
    CHORES_URL: "https://chores.example.com",
    // At another name for this computer, as it needs someone who's signed in.
    HOMESTEAD_URL: `http://127.0.0.1:${port}`,
    HOMESTEAD_OIDC_ISSUER: provider.url,
    HOMESTEAD_OIDC_CLIENT_ID: clientId,
    HOMESTEAD_OIDC_CLIENT_SECRET: clientSecret,
    CHORES_SETUP_CODE: setupCode,
    PARPLAN_URL: "https://parplan.example.com",
    PEFI_URL: "https://pefi.example.com",
    WORKOUT_URL: "https://workout.example.com",
  };
  await start();
});

after(async () => {
  await stop();
  provider.stop();
  rmSync(folder, { recursive: true, force: true });
});

test("each address leads to its app, and no other to any", async () => {
  for (const name of ["Chores", "Parplan", "Pefi", "Workout"]) {
    const { status, text } = await ask(`${name.toLowerCase()}.example.com`, "/");
    assert.equal(status, 200);
    assert.match(text, new RegExp(`<title>${name}`));
  }
  assert.equal((await ask("other.example.com", "/")).status, 404);
  apps("healthcheck");
});

test("people sign in through a provider at home, and nothing else there can be reached", async () => {
  const anna = await login("Anna");
  for (const address of [provider.url, `http://localhost:${port}/`, `http://127.0.0.1:${port}/`]) {
    const res = await anna.request("POST", "/api/import", { body: { url: address } });
    assert.ok(res.status >= 400, `${address}: ${res.status}`);
  }
});

test("data survives a restart, and a backup brings back what was there", async () => {
  const anna = await login("Anna");
  const list = newId("list");
  const sync = async (...ops: unknown[]): Promise<string[]> => {
    const { changes } = await anna.call<{ changes: { id: string }[] }>("POST", "/api/sync", 200, { user: anna.user.id, device: "device-aaa", ops, cursors: {} });
    return changes.map((e) => e.id).sort();
  };
  assert.deepEqual(await sync(edit("list", list, list, { name: "Groceries" })), [list]);

  const copies = join(folder, "copies");
  apps("backup", copies);
  apps("backup", copies); // replaces the first
  assert.equal(statSync(join(copies, "butterbean.db")).mode & 0o777, 0o600);
  const later = newId("list");
  assert.equal((await sync(edit("list", later, later, { name: "Later" }))).length, 2);

  await stop();
  await start();
  assert.equal((await sync()).length, 2);

  await stop();
  apps("restore", "butterbean", join(copies, "butterbean.db"));
  await start();
  assert.deepEqual(await sync(), [list]);

  // As it goes into a container, which can't read the computer's files.
  await stop();
  execFileSync(run, ["restore", "butterbean", "-"], { env, input: readFileSync(join(copies, "butterbean.db")) });
  assert.throws(() => execFileSync(run, ["restore", "butterbean", "-"], { env, input: "something else", stdio: "pipe" }));
  await start();
  assert.deepEqual(await sync(), [list]);
});

test("photos are in a folder of the app's own, and a backup has them", async () => {
  const anna = await login("Anna", `http://127.0.0.1:${port}`);
  const [property, file, upload, other] = [newId("property"), newId("file"), newId("upload"), newId("upload")];
  const png = (text: string) => new Uint8Array([0x89, ...Buffer.from("PNG\r\n\x1a\n", "latin1"), ...Buffer.from(text)]);
  const get = async (id: string) => {
    const res = await anna.request("GET", `/api/uploads/${id}`);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : res.status;
  };
  for (const [id, text] of [[upload, "the valve"], [other, "nothing has it"]] as const) assert.equal((await anna.request("PUT", `/api/uploads/${id}`, { body: png(text) })).status, 204);
  const ops = [edit("property", property, property, { name: "The cottage" }), edit("file", property, file, { upload, format: "image/png" })];
  await anna.call("POST", "/api/sync", 200, { user: anna.user.id, device: "device-aaa", ops, cursors: {} });
  assert.deepEqual(await get(upload), png("the valve"));
  assert.equal(await get(newId("upload")), 404);
  assert.equal(statSync(join(folder, "data/homestead/files", upload)).size, png("the valve").length);

  const copies = join(folder, "photo-copies");
  apps("backup", copies);
  const copied = join(copies, "homestead-files");
  assert.deepEqual(new Uint8Array(readFileSync(join(copied, upload))), png("the valve"));
  assert.equal(statSync(join(copied, upload)).mode & 0o777, 0o600);
  // A file that's gone since the last backup goes from the next, and the others stay as they are.
  rmSync(join(folder, "data/homestead/files", other));
  apps("backup", copies);
  assert.deepEqual(readdirSync(copied), [upload]);

  await stop();
  await start();
  assert.deepEqual(await get(upload), png("the valve"));
  assert.equal(await get(other), 404);
});

test("live updates arrive, and don't hold up a shutdown", async () => {
  const anna = await login("Anna");
  const ended = new AbortController();
  const listen = async (signal?: AbortSignal): Promise<ReadableStreamDefaultReader<Uint8Array>> => {
    const res = await fetch(`http://localhost:${port}/api/events?device=device-bbb`, { signal: signal ?? null, headers: { Cookie: [...anna.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } });
    return res.body!.getReader();
  };
  const reader = await listen(ended.signal);
  await reader.read();
  const list = newId("list");
  await anna.call("POST", "/api/sync", 200, { user: anna.user.id, device: "device-aaa", ops: [edit("list", list, list, { name: "More" })], cursors: {} });
  assert.match(new TextDecoder().decode((await reader.read()).value), /data: sync/);
  // Neither an open app nor one that just closed may hold up a shutdown.
  const open = await listen();
  ended.abort();
  await stop();
  await start();
  await open.cancel().catch(() => {});
});

test("the config is for its owner only", () => {
  const file = join(folder, "data/config.capnp");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(readFileSync(file, "utf8").includes(setupCode));
});

async function login(name: string, url = `http://localhost:${port}`): Promise<Browser> {
  const browser = new Browser({ url, provider } as Server);
  const res = await browser.visit("/auth/login?return=/", name);
  assert.equal(res.status, 200, `${await res.text()}\n${log}`);
  browser.user = await browser.call("GET", "/api/me", 200);
  return browser;
}
