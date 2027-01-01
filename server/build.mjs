// Builds an app's server, with its web app and database migrations inside:
//
//   node server/build.mjs apps/<app>
//
// The app's server/app.ts exports `app`. dist/worker.js is for Cloudflare and
// workerd, and dist/server.js for Node, Bun and Deno.
import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { build } from "esbuild";

const TEXTS = [".css", ".html", ".js", ".json", ".svg", ".txt", ".webmanifest"];

/** The files of a folder and those in it, by path. Source maps stay out. */
async function readFiles(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const names = entries.filter((e) => e.isFile() && !e.name.startsWith(".") && !e.name.endsWith(".map")).map((e) => join(e.parentPath, e.name));
  return Object.fromEntries(
    await Promise.all(names.sort().map(async (name) => {
      const bytes = await readFile(name);
      return [name.slice(folder.length + 1), TEXTS.includes(extname(name)) ? bytes.toString() : { base64: bytes.toString("base64") }];
    })),
  );
}

async function readMigrations(folder) {
  const names = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(join(folder, name), "utf8") })));
}

/** web and migrations are folders. */
export async function buildServer({ name, source, web, migrations, out }) {
  const built = JSON.stringify({ files: web ? await readFiles(web) : {}, migrations: await readMigrations(migrations) });
  const className = name.replace(/(^|-)(\w)/g, (_, _dash, letter) => letter.toUpperCase());
  const entries = {
    worker: `import { worker } from ${at("cloudflare.ts")};
      const { AppObject, handler } = worker(app, built);
      export default handler;
      export { AppObject as ${className} };`,
    server: `import { main } from ${at("light.ts")};
      await main(app, built);`,
  };
  await Promise.all(Object.entries(entries).map(([entry, code]) => build({
    stdin: { contents: `import { app } from ${JSON.stringify(source)};\nconst built = ${built};\n${code}`, resolveDir: import.meta.dirname },
    outfile: join(out, `${entry}.js`),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2024",
    minifySyntax: true,
    external: ["cloudflare:workers"],
    legalComments: "none",
    logLevel: "warning",
  })));
}

const at = (file) => JSON.stringify(join(import.meta.dirname, file));

if (process.argv[1] === import.meta.filename) {
  const app = resolve(process.argv[2] ?? ".");
  await buildServer({
    name: basename(app),
    source: join(app, "server/app.ts"),
    web: join(app, "web/dist"),
    migrations: join(app, "internal/store/migrations"),
    out: join(app, "dist"),
  });
}
