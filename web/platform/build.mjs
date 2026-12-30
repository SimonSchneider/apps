// Builds an app's web folder into its web/dist, which the Go binary embeds:
//
//   node web/platform/build.mjs apps/<app>
import { createHash } from "node:crypto";
import { access, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { build } from "esbuild";

const app = resolve(process.argv[2] ?? ".");
const root = join(app, "web");
const dist = join(root, "dist");
const common = { bundle: true, minify: true, target: ["es2022", "safari16.4"], legalComments: "none", logLevel: "warning" };

for (const name of await readdir(dist).catch(() => [])) {
  if (name !== ".gitkeep") await rm(join(dist, name), { recursive: true });
}
await mkdir(dist, { recursive: true });
await cp(join(root, "static"), dist, { recursive: true });

const result = await build({
  ...common,
  entryPoints: { app: join(root, "src/main.tsx"), style: join(root, "src/style.css") },
  outdir: join(dist, "assets"),
  entryNames: "[name]-[hash]",
  format: "esm",
  sourcemap: true,
  jsx: "automatic",
  jsxImportSource: "preact",
  metafile: true,
});
const outputs = Object.keys(result.metafile.outputs).map((f) => `/assets/${basename(f)}`);
const only = (ext) => outputs.find((f) => f.endsWith(ext));

// Without these, an installed app has no icon, and nothing else notices.
const { icons } = JSON.parse(await readFile(join(dist, "manifest.webmanifest"), "utf8"));
if (!icons?.length) throw new Error("manifest.webmanifest has no icons");
for (const { src } of icons) await access(join(dist, src));

const html = await readFile(join(dist, "index.html"), "utf8");
await writeFile(join(dist, "index.html"), html.replace("%CSS%", only(".css")).replace("%JS%", only(".js")));

// The service worker's version covers every file, so any change replaces its cache.
const files = [...(await readdir(join(root, "static"))).map((f) => `/${f}`), only(".js"), only(".css")].sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(await readFile(join(dist, f)));
await build({
  ...common,
  entryPoints: [join(import.meta.dirname, "sw.ts")],
  outfile: join(dist, "sw.js"),
  // index.html goes by "/", as the server redirects its real name there.
  define: { NAME: JSON.stringify(basename(app)), ASSETS: JSON.stringify(files.map((f) => (f === "/index.html" ? "/" : f))), VERSION: JSON.stringify(hash.digest("hex").slice(0, 16)) },
});
