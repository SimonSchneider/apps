// What Chores's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { english } from "../../../server/english.ts";
import { schema } from "../web/src/schema.ts";
import { calendars } from "./calendars.ts";

export const app: App = {
  id: "chores",
  name: "Chores",
  schema,
  policy: "img-src 'self' data:",
  routes: calendars,
  texts: english("Chores"),
};
