// What New app's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { schema } from "../web/src/schema.ts";

export const app: App = {
  id: "newapp",
  name: "New app",
  schema,
  policy: "img-src 'self' data:",
  texts: english("New app"),
};
