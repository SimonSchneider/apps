// What Homestead's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { swedish } from "../../../server/swedish.ts";
import { schema } from "../web/src/schema.ts";

export const app: App = {
  id: "homestead",
  name: "Homestead",
  schema,
  policy: "img-src 'self' data:",
  texts: english("Homestead"),
  languages: { en: english("Homestead"), sv: swedish("Homestead") },
};
