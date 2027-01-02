// Makes workerd's config for several apps in one process, from each app's
// server/wrangler.jsonc and the settings in the environment. An app runs if it
// has an address: PARPLAN_URL for Parplan.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** What only matters on Cloudflare, or is read elsewhere. Anything else that isn't known here is an error, so that nothing goes missing silently. */
const ONLY_ON_CLOUDFLARE = ["$schema", "keep_vars", "preview_urls", "workers_dev", "routes", "send_metrics", "observability", "no_bundle"];

/** Reads JSON with comments and with commas after the last of something. */
export function readJsonc(text) {
  const skip = (pattern, by) => (text = text.replace(pattern, (all, string) => string ?? by));
  skip(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, " ");
  skip(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, "");
  return JSON.parse(text);
}

/** The start of an app's settings, as in server/config.ts. */
const prefixOf = (name) => name.toUpperCase().replaceAll("-", "_") + "_";

/** All apps in a folder such as apps, by what their wrangler.jsonc says. */
export function findApps(folder) {
  const files = readdirSync(folder).sort().map((name) => join(folder, name, "server/wrangler.jsonc"));
  return files.filter(existsSync).map(readApp);
}

function readApp(file) {
  const { name, main, compatibility_date, compatibility_flags = [], vars = {}, durable_objects, migrations = [], r2_buckets = [], ...others } = readJsonc(readFileSync(file, "utf8"));
  const unknown = Object.keys(others).filter((key) => !ONLY_ON_CLOUDFLARE.includes(key));
  const classes = [];
  for (const { tag: _, new_sqlite_classes = [], ...more } of migrations) {
    classes.push(...new_sqlite_classes);
    unknown.push(...Object.keys(more).map((key) => `migrations.${key}`));
  }
  // A bucket is a folder here, and one is enough: files go by ids that nothing else has.
  const folders = r2_buckets.map(({ binding, bucket_name: _, ...more }) => {
    unknown.push(...Object.keys(more).map((key) => `r2_buckets.${key}`));
    return binding;
  });
  if (folders.length > 1) unknown.push("more than one of r2_buckets");
  if (unknown.length > 0) throw new Error(`${file} has ${unknown.join(", ")}, which workerd/config.mjs doesn't know`);
  const bindings = durable_objects.bindings.map(({ name, class_name }) => ({ name, class: class_name }));
  return { name, main: join(dirname(file), main), date: compatibility_date, flags: compatibility_flags, vars, bindings, classes, folders };
}

/** The apps that have an address, each with its settings. */
export function chooseApps(apps, env, readFile = (name) => readFileSync(name, "utf8")) {
  const prefixes = apps.map(({ name }) => prefixOf(name));
  const wrong = [];
  const chosen = [];
  for (const app of apps) {
    const prefix = prefixOf(app.name);
    // MY_APP_URL is about my-app, even if there's an app called my.
    const own = Object.keys(env).filter((key) => env[key] && key.startsWith(prefix) && !prefixes.some((p) => p.length > prefix.length && p.startsWith(prefix) && key.startsWith(p)));
    if (own.length === 0) continue;
    const settings = { ...app.vars };
    for (const key of own) {
      if (!key.endsWith("_FILE")) settings[key] = env[key];
      else {
        try {
          settings[key.slice(0, -"_FILE".length)] = readFile(env[key]).trim();
        } catch (err) {
          wrong.push(`${key}: ${err.message}`);
        }
      }
    }
    const url = URL.parse(settings[`${prefix}URL`] ?? "");
    if (!url || !/^https?:$/.test(url.protocol)) wrong.push(`${prefix}URL must be the app's address, such as https://${app.name}.example.com`);
    else if (chosen.some((other) => other.host === url.host)) wrong.push(`${prefix}URL is another app's address too`);
    else chosen.push({ ...app, settings, url: url.origin, host: url.host });
  }
  if (wrong.length > 0) throw new Error(wrong.join("\n"));
  if (chosen.length === 0) throw new Error(`Give at least one app an address, in ${prefixes.map((p) => `${p}URL`).join(", ")}`);
  return chosen;
}

/** Where an app's database is, in the folder for data. */
export const folderOf = (app, data) => join(data, app.name);

/** Where the photos and other files are that people added, in an app that takes them. */
export const filesOf = (app, data) => join(folderOf(app, data), "files");

/** A text in Cap'n Proto's own notation. */
const quote = (text) => `"${text.replace(/["\\]/g, "\\$&").replace(/[\x00-\x1f\x7f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)}"`;
const list = (items) => `[${items.join(", ")}]`;

/**
 * The config. Every app is a Worker with a folder for its database, and nothing
 * but its own settings. Requests go to the app that has the address.
 *
 * workerd makes the names of the databases' files from uniqueKey, so that must
 * never change.
 */
export function makeConfig(apps, { router, data, address }) {
  const workers = apps.map(
    (app) => `
    (name = ${quote(app.name)}, worker = (
      modules = [(name = "worker.js", esModule = embed ${quote(app.main)})],
      compatibilityDate = ${quote(app.date)},
      compatibilityFlags = ${list(app.flags.map(quote))},
      durableObjectNamespaces = ${list(app.classes.map((c) => `(className = ${quote(c)}, uniqueKey = ${quote(`${app.name}-${c}`)}, enableSql = true)`))},
      durableObjectStorage = (localDisk = ${quote(`${app.name} data`)}),
      bindings = ${list([
        ...app.bindings.map((b) => `(name = ${quote(b.name)}, durableObjectNamespace = ${quote(b.class)})`),
        ...Object.entries(app.settings).map(([name, value]) => `(name = ${quote(name)}, text = ${quote(String(value))})`),
        ...app.folders.map((name) => `(name = ${quote(name)}, service = ${quote(`${app.name} files`)})`),
        `(name = "LOGIN_NETWORK", service = "login network")`,
      ])},
    )),
    (name = ${quote(`${app.name} data`)}, disk = (path = ${quote(folderOf(app, data))}, writable = true)),${
      app.folders.length > 0
        ? `
    (name = ${quote(`${app.name} files`)}, disk = (path = ${quote(filesOf(app, data))}, writable = true)),`
        : ""
    }`,
  );
  return `using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "router", worker = (
      modules = [(name = "router.js", esModule = embed ${quote(router)})],
      compatibilityDate = ${quote(apps.map((app) => app.date).sort().at(-1))},
      bindings = ${list([`(name = "HOSTS", json = ${quote(JSON.stringify(Object.fromEntries(apps.map((app) => [app.host, app.name]))))})`, ...apps.map((app) => `(name = ${quote(app.name)}, service = ${quote(app.name)})`)])},
    )),
    # Only a login provider may be in the home network. By themselves, apps reach
    # nothing but the public internet.
    (name = "login network", network = (allow = ["public", "private"], tlsOptions = (trustBrowserCas = true))),${workers.join("")}
  ],
  sockets = [(name = "http", address = ${quote(address)}, http = (), service = "router")],
);
`;
}
