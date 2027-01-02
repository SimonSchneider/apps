// A small app for the tests of the shared server: it has everything that apps
// share and nothing else.
import type { App } from "../../../server/app.ts";
import { Invalid } from "../../../server/errors.ts";
import { nothing, readJson } from "../../../server/http.ts";
import { Problem } from "../../../server/mcp.ts";
import { documentType } from "../../../server/uploads.ts";
import type { RootsOf, TypesOf } from "../../../web/platform/define.ts";
import { schema } from "./schema.ts";

declare module "../../../web/platform/schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends RootsOf<typeof schema.declared> {}
}

const texts: App["texts"] = {
  failed: "failed", back: "back", unreachable: "unreachable", expired: "expired", refused: "refused", incomplete: "incomplete",
  unnamed: "unnamed", unknownPasskey: "unknown passkey", setupCode: "wrong setup code", late: "late", lastPasskey: "last passkey", badPasskey: "bad passkey",
};

export const app: App = {
  id: "test",
  name: "Test",
  schema,
  texts,
  // The same in a language of its own, for the one text that a test reads.
  languages: { en: texts, sv: { ...texts, setupCode: "fel startkod" } },
  // The policy of an app with a Web Worker, which runs from the page's copy of its script.
  policy: "img-src 'self'; worker-src 'self' blob:",
  accountInvites: true,
  // An item can have a picture or a PDF.
  uploads: { in: [["listItem", "picture"]], max: 1 << 20, typeOf: documentType },
  tools: {
    instructions: "Lists to shop from.",
    list: [
      {
        name: "list_items",
        title: "List items",
        description: "Everything on every list",
        input: { type: "object" },
        readOnly: true,
        call: ({ data }) => data.all("listItem").map(({ id, name, scope }) => ({ id, name, scope })),
      },
      {
        name: "add_items",
        title: "Add items",
        description: "Adds items to a list",
        input: {
          type: "object",
          properties: { list: { type: "string" }, names: { type: "array", items: { type: "string", maxLength: 10 }, maxItems: 3 }, try: { type: "boolean" } },
          required: ["list", "names"],
        },
        call({ data, discard }, { list, names, try: trying }: { list: string; names: string[]; try?: boolean }) {
          if (!data.get("list", list)) throw new Problem("There's no such list");
          for (const name of names) data.create("listItem", list, { name });
          if (trying) discard();
          return data.all("listItem", list).map((i) => i.name);
        },
      },
    ],
  },
  routes(server) {
    // Tests of what expires move the clock ahead, instead of waiting for days.
    server.routes.add("POST /test/clock", async (request) => {
      const { seconds } = await readJson(request);
      if (typeof seconds !== "number") throw new Invalid();
      server.store.now = () => Math.round(Date.now() + seconds * 1000);
      return nothing();
    });
    // What runs once a day, now.
    server.routes.add("POST /test/tidy", async () => {
      await server.work?.tidy?.();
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
