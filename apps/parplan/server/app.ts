// What Parplan's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { swedish } from "../../../server/swedish.ts";
import { schema } from "../web/src/schema.ts";
import { tools } from "./tools.ts";

/** Skatteverket's open data, which the web app reads directly. So the server never learns where anyone lives before they save it in a plan. */
const TAX_TABLES = "https://skatteverket.entryscape.net";

export const app: App = {
  id: "parplan",
  name: "Parplan",
  schema,
  policy: `connect-src 'self' ${TAX_TABLES}; img-src 'self' data:`,
  tools,
  texts: swedish("Parplan"),
};
