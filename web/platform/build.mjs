// Builds an app's web folder into its web/dist, which server/build.mjs puts in the server:
//
//   node web/platform/build.mjs apps/<app>
//
// An app with web/src/worker.ts gets a second script, which platform/worker.ts
// starts as a Web Worker.
//
// What an app takes in with import() is a script of its own, which the page
// only loads when it gets there. That's for what's large and seldom needed.
import { createHash } from "node:crypto";
import { access, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { build } from "esbuild";

const app = resolve(process.argv[2] ?? ".");
const root = join(app, "web");
const dist = join(root, "dist");
const common = { bundle: true, minify: true, target: ["es2022", "safari16.4"], legalComments: "none", logLevel: "warning" };

for (const name of await readdir(dist).catch(() => [])) {
  await rm(join(dist, name), { recursive: true });
}
await mkdir(dist, { recursive: true });
await cp(join(root, "static"), dist, { recursive: true });

const hashed = { ...common, outdir: join(dist, "assets"), entryNames: "[name]-[hash]", sourcemap: true, metafile: true };
const built = (result) => Object.keys(result.metafile.outputs).map((f) => `/assets/${basename(f)}`);

// The worker comes first, as the app's script has to name it. Only the page starts workers.
const source = join(root, "src/worker.ts");
const worker = await access(source).then(
  async () => built(await build({ ...hashed, entryPoints: { worker: source }, format: "iife", define: { WORKER_SCRIPT: "undefined" } })).find((f) => f.endsWith(".js")),
  () => undefined,
);

const result = await build({
  ...hashed,
  entryPoints: { app: join(root, "src/main.tsx"), style: join(root, "src/style.css") },
  format: "esm",
  splitting: true,
  chunkNames: "[name]-[hash]",
  jsx: "automatic",
  jsxImportSource: "preact",
  ...(worker && { define: { WORKER_SCRIPT: JSON.stringify(worker) } }),
});
const outputs = built(result).filter((f) => !f.endsWith(".map"));
// The page starts with the first of these, which loads the others.
const started = Object.entries(result.metafile.outputs).find(([, output]) => output.entryPoint?.endsWith("src/main.tsx"));
const only = (ext) => (ext === ".js" ? `/assets/${basename(started[0])}` : outputs.find((f) => f.endsWith(ext)));

// Without these, an installed app has no icon, and nothing else notices.
const { icons } = JSON.parse(await readFile(join(dist, "manifest.webmanifest"), "utf8"));
if (!icons?.length) throw new Error("manifest.webmanifest has no icons");
for (const { src } of icons) await access(join(dist, src));

const html = await readFile(join(dist, "index.html"), "utf8");
await writeFile(join(dist, "index.html"), html.replace("%CSS%", only(".css")).replace("%JS%", only(".js")));

// The service worker's version covers every file, so any change replaces its cache.
const files = [...(await readdir(join(root, "static"))).map((f) => `/${f}`), ...outputs, ...(worker ? [worker] : [])].sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(await readFile(join(dist, f)));
await build({
  ...common,
  entryPoints: [join(import.meta.dirname, "sw.ts")],
  outfile: join(dist, "sw.js"),
  // index.html goes by "/", as the server redirects its real name there.
  define: { NAME: JSON.stringify(basename(app)), ASSETS: JSON.stringify(files.map((f) => (f === "/index.html" ? "/" : f))), VERSION: JSON.stringify(hash.digest("hex").slice(0, 16)) },
});
