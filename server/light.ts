// Runs one app by itself on a small computer, in Node, Bun or Deno, without any
// packages. The data is in one SQLite file.
import { chmodSync, existsSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { Server, type App, type Built, type Work } from "./app.ts";
import { prefixOf, readConfig, recover } from "./config.ts";
import { fetchPublic } from "./outside-light.ts";
import { openFile } from "./sqlite.ts";
import { DAY, HOUR } from "./store.ts";
import type { Bytes } from "./uploads.ts";

/** Does what the command line says. */
export async function main(app: App, built: Built): Promise<void> {
  const args = process.argv.slice(2);
  const get = (setting: string, fallback: string) => process.env[`${prefixOf(app.id)}_${setting}`] || fallback;
  const file = get("DB", `${app.id}.db`);
  const [host, port] = readAddress(get("ADDR", ":8080"));
  // Files that people add are in a folder next to the database, unless a setting says where.
  const folder = app.uploads && get("FILES", `${file.replace(/\.db$/, "")}-files`);
  const start = () => new Server(app, built, readConfig(app, process.env, (name) => readFileSync(name, "utf8")), openFile(file), fetchPublic, folder ? bytesIn(folder) : undefined);
  try {
    if (args.length === 0) await serve(app, start(), host, port);
    else if (args.length === 1 && args[0] === "healthcheck") {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`the server answered ${res.status}`);
    } else if (args.length === 2 && args[0] === "backup") {
      if (!existsSync(file)) throw new Error(`there's no ${file}`); // or this would make one
      backUp(file, args[1]!);
    } else if (args.length === 2 && args[0] === "recover") {
      if (!existsSync(file)) throw new Error(`there's no ${file}`);
      const server = start();
      console.log(recover(server.config, server.store, args[1]!));
    } else {
      console.error(`usage: ${app.id} [healthcheck | backup FILE | recover NAME]\n\nSettings are read from the environment, see the README.`);
      process.exitCode = 2;
    }
  } catch (err) {
    console.error(`${app.id}:`, err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}

/** Keeps files in a folder, each under its id. Ids have nothing in them that leads out of it. */
function bytesIn(folder: string): Bytes {
  const path = (id: string) => join(folder, id);
  return {
    async put(id, data) {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      // Whole or not at all, also if the power goes meanwhile.
      const part = `${path(id)}.part`;
      await writeFile(part, data, { mode: 0o600 });
      await rename(part, path(id));
    },
    get: (id) => readFile(path(id)).then((data) => new Uint8Array(data), (err) => (err.code === "ENOENT" ? undefined : Promise.reject(err))),
    delete: (id) => rm(path(id), { force: true }),
  };
}

/** Copies the database to a file, also while the server runs. What was there is only replaced once the copy is whole. */
function backUp(file: string, to: string): void {
  if (existsSync(to) && realpathSync(to) === realpathSync(file)) throw new Error(`${to} is the database itself`);
  const copy = `${to}.part`;
  rmSync(copy, { force: true });
  try {
    openFile(file).all("VACUUM INTO ?", copy);
    chmodSync(copy, 0o600);
    renameSync(copy, to);
  } finally {
    rmSync(copy, { force: true });
  }
}

/** Reads ":8080" or "localhost:8080". */
function readAddress(address: string): [host: string | undefined, port: number] {
  const at = address.lastIndexOf(":");
  return [address.slice(0, at).replace(/^\[|\]$/g, "") || undefined, Number(address.slice(at + 1))];
}

async function serve(app: App, server: Server, host: string | undefined, port: number): Promise<void> {
  const http = createServer({ requestTimeout: 60_000, headersTimeout: 10_000, keepAliveTimeout: 120_000 }, (req, res) => {
    answer(server, req, res).catch((err) => {
      if (!res.destroyed) console.error("request failed", err);
      res.destroy();
    });
  });
  await new Promise<void>((listening, failed) => http.once("error", failed).listen(port, host, listening));
  if (server.work) void keepWorking(server, server.work);
  console.log(`${app.id} is running on port ${port} as ${server.config.publicUrl.origin}`);
  await new Promise((stop) => ["SIGINT", "SIGTERM"].forEach((signal) => process.once(signal, stop)));
  server.stop();
  await new Promise((closed) => {
    http.close(closed);
    setInterval(() => http.closeIdleConnections(), 50); // as soon as they've had their answers
    setTimeout(() => http.closeAllConnections(), 5000);
  });
  process.exit();
}

/** Works in the background, for as long as the program runs. */
async function keepWorking(server: Server, work: Work): Promise<void> {
  let wake = (): void => {};
  let asked = false;
  server.wake = () => {
    asked = true;
    wake();
  };
  let tidied = 0;
  for (;;) {
    asked = false;
    let wait = HOUR; // in case it fails
    try {
      if (Date.now() - tidied > DAY) {
        tidied = Date.now();
        await work.tidy?.();
      }
      wait = await work.step();
    } catch (err) {
      console.error("work in the background failed", err);
    }
    if (!asked) await new Promise<void>((next) => setTimeout((wake = next), wait));
  }
}

/** Passes a request on as the web platform has it, and the answer back. */
async function answer(server: Server, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? "GET";
  const url = URL.parse(`http://${req.headers.host ?? "localhost"}${req.url}`);
  if (!url || !req.url?.startsWith("/")) return void res.writeHead(400).end();
  const headers = new Headers();
  for (const [name, values] of Object.entries(req.headersDistinct)) for (const value of values ?? []) headers.append(name, value);
  const hasBody = method !== "GET" && method !== "HEAD";
  const request = new Request(url, { method, headers, ...(hasBody && { body: Readable.toWeb(req) as ReadableStream, duplex: "half" }) });
  const response = await server.handle(request);
  res.statusCode = response.status;
  for (const [name, value] of response.headers) if (name !== "set-cookie") res.setHeader(name, value);
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) res.setHeader("Set-Cookie", cookies);
  // The rest of what nobody read would look like the next request.
  if (hasBody && !req.complete) res.setHeader("Connection", "close");
  if (!response.body || method === "HEAD") return void res.end();
  const reader = response.body.getReader();
  res.once("close", () => void reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return void res.end();
    if (!res.write(value)) await new Promise<void>((ready) => (res.once("drain", ready), res.once("close", ready)));
  }
}
