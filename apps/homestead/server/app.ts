// What Homestead's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { swedish } from "../../../server/swedish.ts";
import { documentType } from "../../../server/uploads.ts";
import { schema } from "../web/src/schema.ts";
import { guests } from "./guests.ts";
import { tools } from "./tools.ts";

export const app: App = {
  id: "homestead",
  name: "Homestead",
  schema,
  // Photos are shown from the device's own copy, at blob: addresses. The worker that reads PDFs starts from a copy too.
  policy: "img-src 'self' data: blob:; worker-src 'self' blob:",
  // Photos, which devices make smaller first, and manuals.
  uploads: { in: [["file", "upload"]], max: 25 << 20, typeOf: documentType },
  routes: guests,
  tools,
  texts: english("Homestead"),
  languages: { en: english("Homestead"), sv: swedish("Homestead") },
};
