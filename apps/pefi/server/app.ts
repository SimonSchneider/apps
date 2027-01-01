// What Pefi's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { schema } from "../web/src/schema.ts";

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
  texts: {
    failed: "Couldn’t sign in",
    back: "Back to Pefi",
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
