// The built web app, which is inside the program. web/platform/build-server.mjs
// puts it there.

/** By path without the first slash. Pictures are in Base64. */
export type Files = Record<string, string | { base64: string }>;

const TYPES: Record<string, string> = {
  css: "text/css; charset=utf-8",
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  map: "application/json",
  png: "image/png",
  svg: "image/svg+xml",
  txt: "text/plain; charset=utf-8",
  webmanifest: "application/manifest+json",
  woff2: "font/woff2",
};

const extensionOf = (name: string): string => /\.([^./]*)$/.exec(name)?.[1] ?? "";

/** Paths that aren't files get index.html, whose router takes it from there. */
export function serveFile(files: Files, path: string): Response {
  const name = path.replace(/^\/+/, "");
  if (name === "index.html") return new Response(null, { status: 301, headers: { Location: "/", "Cache-Control": "no-cache" } });
  const exists = name !== "" && Object.hasOwn(files, name);
  if (!exists && extensionOf(name)) {
    return new Response("404 page not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" } });
  }
  const served = exists ? name : "index.html";
  const file = files[served];
  if (file === undefined) return new Response("The web app isn't built into this program.\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(typeof file === "string" ? file : Buffer.from(file.base64, "base64"), {
    headers: {
      "Content-Type": TYPES[extensionOf(served)] ?? "application/octet-stream",
      // These names contain a hash of the contents.
      "Cache-Control": name.startsWith("assets/") && exists ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
