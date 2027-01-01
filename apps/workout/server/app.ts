// What Workout's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { toEntity } from "../../../server/store.ts";
import { logId, toRecord } from "../web/src/log/records.ts";
import { schema } from "../web/src/schema.ts";

export const app: App = {
  id: "workout",
  name: "Workout",
  schema,
  policy: "connect-src 'self'; img-src 'self' data:",
  accountInvites: true,
  // Nobody should have to sign in at the gym.
  sessionTtl: "8760h",
  // A file as the web app exports it: everything in the log, deleted things included.
  backup(store, user) {
    const log = logId(user);
    const rows = store.db.all<Parameters<typeof toEntity>[0]>("SELECT id, type, scope_id, fields, stamps FROM entities WHERE scope_id = ? AND id <> ? ORDER BY seq", log, log);
    return { app: "workout", version: 1, records: rows.map((row) => toRecord(toEntity(row))) };
  },
  routes({ routes, config }) {
    // Where the app went before it had these screens itself. A phone that still
    // has that version goes on using it until it finds the new one. What it sends
    // to /api/sync is answered with an error. It then keeps its changes, and the
    // new version brings them over.
    const leadTo = (path: string) => () => new Response(null, { status: 302, headers: { Location: path } });
    if (!config.provider) routes.add("GET /auth/login", leadTo("/signin"));
    routes.add("GET /auth/account", leadTo("/account"));
  },
  texts: {
    failed: "Couldn’t sign you in",
    back: "Back to Workout",
    unreachable: "The login provider can't be reached right now. Try again in a moment.",
    expired: "This login attempt has expired.",
    refused: "The login provider turned down the request.",
    incomplete: "The login could not be completed.",
    unnamed: "Unnamed",
    unknownPasskey: "This passkey isn’t known here, or it took too long. If you removed it from your account, delete it from this device too.",
    setupCode: "That isn’t the setup code.",
    late: "This took too long, or the link was already used. Try again.",
    lastPasskey: "This is your only way to sign in. Add another passkey first.",
    badPasskey: "That passkey couldn’t be checked. Try again.",
  },
};
