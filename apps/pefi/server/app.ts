// What Pefi's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { Invalid } from "../../../server/errors.ts";
import { json } from "../../../server/http.ts";
import { schema } from "../web/src/schema.ts";
import { findIcon, isSite } from "./icons.ts";
import { tools } from "./tools.ts";

// What the web app reads straight from others, and keeps on the device.
/** Skatteverket's open data. */
const TAX_TABLES = "https://skatteverket.entryscape.net";
/** Frankfurter, which has the rates of the European Central Bank. */
const EXCHANGE_RATES = "https://api.frankfurter.dev";

export const app: App = {
  id: "pefi",
  name: "Pefi",
  schema,
  // Its Web Worker, for the forecast, runs from the page's own copy of its script, which is a blob.
  policy: `connect-src 'self' ${TAX_TABLES} ${EXCHANGE_RATES}; img-src 'self' data:; worker-src 'self' blob:`,
  tools,
  routes(server) {
    // In JSON, so that nothing from another website is served as a file of this one.
    server.signedIn("GET /api/icons/:host", async (_session, _, { host }) => {
      if (!isSite(host!)) throw new Invalid("not a website");
      return json({ icon: await findIcon(server.fetchPublic, host!) });
    });
  },
  texts: english("Pefi"),
};
