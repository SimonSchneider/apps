// The same small app as in the folder `app`, for the TypeScript server: it has
// everything that apps share and nothing else.
import type { App } from "../../../server/app.ts";
import { Invalid } from "../../../server/errors.ts";
import { nothing, readJson } from "../../../server/http.ts";
import { schema } from "./schema.ts";

export const app: App = {
  id: "test",
  name: "Test",
  schema,
  texts: {
    failed: "failed", back: "back", unreachable: "unreachable", expired: "expired", refused: "refused", incomplete: "incomplete",
    unnamed: "unnamed", unknownPasskey: "unknown passkey", setupCode: "wrong setup code", late: "late", lastPasskey: "last passkey", badPasskey: "bad passkey",
  },
  // The policy of an app with a Web Worker, which runs from the page's copy of its script.
  policy: "img-src 'self'; worker-src 'self' blob:",
  accountInvites: true,
  backup: (all) => all,
  routes(server) {
    // Tests of what expires move the clock ahead, instead of waiting for days.
    server.routes.add("POST /test/clock", async (request) => {
      const { seconds } = await readJson(request);
      if (typeof seconds !== "number") throw new Invalid();
      server.store.now = () => Math.round(Date.now() + seconds * 1000);
      return nothing();
    });
    // A new version of the web app, as text by file name.
    server.routes.add("PUT /test/web", async (request) => {
      server.files = (await readJson(request)) as Record<string, string>;
      return nothing();
    });
    server.files = { "index.html": "<title>app</title>", "assets/app-1.js": "js", "manifest.webmanifest": "{}" };
  },
};
