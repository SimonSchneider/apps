// What Homestead's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { swedish } from "../../../server/swedish.ts";
import { documentType } from "../../../server/uploads.ts";
import { WORDS_HEAD } from "../web/src/manuals.ts";
import { schema } from "../web/src/schema.ts";
import { guests } from "./guests.ts";
import { tools } from "./tools.ts";

/** The text of a manual, which a device read out of the PDF. It's served as plain text, whatever is in it. */
const wordsType = (data: Uint8Array): string | undefined =>
  Buffer.from(data.subarray(0, WORDS_HEAD.length)).toString("latin1") === WORDS_HEAD ? "text/plain; charset=utf-8" : undefined;

export const app: App = {
  id: "homestead",
  name: "Homestead",
  schema,
  // Photos are shown from the device's own copy, at blob: addresses. The worker that reads PDFs starts from a copy too.
  policy: "img-src 'self' data: blob:; worker-src 'self' blob:",
  // Photos, which devices make smaller first, manuals, and the text of manuals for search.
  uploads: { in: [["file", "upload"], ["file", "words"]], max: 25 << 20, typeOf: (data) => documentType(data) ?? wordsType(data) },
  routes: guests,
  tools,
  texts: english("Homestead"),
  languages: { en: english("Homestead"), sv: swedish("Homestead") },
};
