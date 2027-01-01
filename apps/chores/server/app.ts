// What Chores's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { schema } from "../web/src/schema.ts";
import { calendars } from "./calendars.ts";

export const app: App = {
  id: "chores",
  name: "Chores",
  schema,
  policy: "img-src 'self' data:",
  routes: calendars,
  texts: {
    failed: "Couldn’t sign in",
    back: "Back to Chores",
    unreachable: "The login service can’t be reached right now. Try again in a moment.",
    expired: "Signing in took too long. Try again.",
    refused: "The login service refused.",
    incomplete: "Signing in couldn’t be completed.",
    unnamed: "Unnamed",
    unknownPasskey: "This passkey isn’t known here, or it took too long. If you removed it from your account, you can delete it from the device too.",
    setupCode: "Wrong setup code.",
    late: "That took too long, or the link was already used. Try again.",
    lastPasskey: "This is your only way to sign in. Add another passkey first.",
    badPasskey: "The passkey couldn’t be checked. Try again.",
  },
};
