// What `workerd/apps` does besides running: see there.
import { once } from "node:events";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chooseApps, filesOf, findApps, folderOf, makeConfig } from "./config.mjs";

const [command, ...args] = process.argv.slice(2);
const apps = findApps(join(import.meta.dirname, "../apps"));
const data = resolve(process.env.APPS_DATA || "data");
const address = process.env.APPS_ADDR || "0.0.0.0:8080";

try {
  if (command === "config" && args.length === 0) config();
  else if (command === "backup" && args.length === 1) backup(args[0]);
  else if (command === "restore" && args.length === 2) restore(...args);
  else if (command === "healthcheck" && args.length === 0) await healthcheck();
  else {
    console.error("usage: apps [backup FOLDER | restore APP FILE | healthcheck]\n\nSee workerd/README.md.");
    process.exitCode = 2;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}

/** Writes workerd's config. It has secrets in it, so it's next to the databases, for nobody else to read. */
function config() {
  const chosen = chooseApps(apps, process.env);
  for (const app of chosen) {
    if (!existsSync(app.main)) throw new Error(`${app.main} is missing. Build it with: make -C apps/${app.name} build`);
    mkdirSync(folderOf(app, data), { recursive: true });
    if (app.folders.length > 0) mkdirSync(filesOf(app, data), { recursive: true, mode: 0o700 });
  }
  const file = join(data, "config.capnp");
  rmSync(file, { force: true });
  writeFileSync(file, makeConfig(chosen, { router: join(import.meta.dirname, "router.js"), data, address }), { mode: 0o600 });
  for (const app of chosen) console.error(`${app.name} is at ${app.url}`);
  console.log(file);
}

/** An app's database, or undefined if it never ran. Each app has one Durable Object, and so one file. */
function databaseOf(app) {
  const folder = join(folderOf(app, data), `${app.name}-${app.classes[0]}`);
  const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite") : [];
  if (files.length > 1) throw new Error(`${folder} has more than one database`);
  return files[0] && join(folder, files[0]);
}

/**
 * Copies every app's database to a folder, also while they run. Each older
 * copy is replaced once the new one is whole. The photos and other files that
 * people added go next to it, in <app>-files.
 */
function backup(folder) {
  mkdirSync(folder, { recursive: true });
  let copied = 0;
  for (const app of apps) {
    const file = databaseOf(app);
    const to = join(folder, `${app.name}.db`);
    if (!file || !copy(file, to)) continue;
    copied++;
    console.log(to);
    // After the database, so that the copy has every file that its database knows of.
    if (app.folders.length > 0) console.log(copyFiles(filesOf(app, data), join(folder, `${app.name}-files`)));
  }
  if (copied === 0) throw new Error(`there are no databases in ${data}`);
}

/** Makes a folder have the files of another. A file never changes, so those that are there already are left alone. */
function copyFiles(from, to) {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  const wanted = new Set(existsSync(from) ? readdirSync(from).filter((name) => statSync(join(from, name)).isFile()) : []);
  const there = new Set(readdirSync(to));
  for (const name of there) if (!wanted.has(name)) rmSync(join(to, name), { recursive: true, force: true });
  for (const name of wanted) {
    if (there.has(name)) continue;
    const part = join(to, `${name}.part`);
    copyFileSync(join(from, name), part);
    chmodSync(part, 0o600);
    renameSync(part, join(to, name));
  }
  return to;
}

/** Puts a backup in place of an app's database. Nothing may run meanwhile. The file "-" is stdin. */
function restore(name, from) {
  const app = apps.find((a) => a.name === name);
  if (!app) throw new Error(`there's no app called ${name}`);
  const to = databaseOf(app);
  if (!to) throw new Error(`${name} has no database yet. Start it and open it once, so that there's one to replace.`);
  if (from === "-") {
    const received = `${to}.received`;
    try {
      writeFileSync(received, readFileSync(0), { mode: 0o600 });
      put(app, received, to, "what came in");
    } finally {
      rmSync(received, { force: true });
    }
  } else if (existsSync(from)) put(app, from, to, from);
  else throw new Error(`there's no ${from}`);
}

function put(app, from, to, called) {
  if (realpathSync(from) === realpathSync(to)) throw new Error(`${from} is the database itself`);
  // Everything that's in the files next to it goes into the database first, so that what was there can be kept whole.
  const part = `${to}.new`;
  if (!copy(from, part)) throw new Error(`${called} isn't a backup of an app`);
  copy(to, `${to}.replaced`);
  for (const end of ["-wal", "-shm"]) rmSync(to + end, { force: true });
  renameSync(part, to);
  console.log(`${app.name} has the data of ${called}. What it had before is in ${to}.replaced`);
}

/** Copies a database, or returns false if no app has ever used it. */
function copy(from, to) {
  const part = `${to}.part`;
  rmSync(part, { force: true });
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 10000");
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_version'").get()) return false;
    db.prepare("VACUUM INTO ?").run(part);
    chmodSync(part, 0o600);
    renameSync(part, to);
    return true;
  } finally {
    db.close();
    rmSync(part, { force: true });
  }
}

async function healthcheck() {
  const port = address.slice(address.lastIndexOf(":") + 1);
  // Under a name that no app has, the router answers for all of them.
  const req = get({ host: "127.0.0.1", port, path: "/healthz", headers: { Host: "apps.invalid" }, signal: AbortSignal.timeout(5000) });
  const [res] = await once(req, "response");
  const text = Buffer.concat(await res.toArray()).toString();
  if (res.statusCode !== 200) throw new Error(text);
}
