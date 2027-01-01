// What Pefi's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { schema } from "../web/src/schema.ts";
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
  texts: english("Pefi"),
};
