// The link that guests open, which takes no account. It's a secret in an
// address, printed as a QR code. It gives what's marked for guests and nothing
// else: web/src/guests.ts picks it. All that guests can write is a report.
import type { Server } from "../../../server/app.ts";
import { first } from "../../../server/database.ts";
import { Invalid, NotFound, Refusal } from "../../../server/errors.ts";
import { json, nothing, readJson, textIn } from "../../../server/http.ts";
import { newId, randomText } from "../../../server/secrets.ts";
import { requireOwner } from "../../../server/sharing.ts";
import { DAY } from "../../../server/store.ts";
import type { Reads } from "../web/src/guides.ts";
import { forGuests, photosForGuests } from "../web/src/guests.ts";
import { maxLength } from "../web/src/schema.ts";

const MAX_BODY = 16 << 10;
/** In one property and day. Whoever has the link could otherwise fill everyone's devices. */
const MAX_REPORTS = 20;

export function guests(server: Server): void {
  const { store } = server;
  const linkOf = (property: string) => first<{ token: string }>(store.db, "SELECT token FROM guest_links WHERE scope_id = ?", property);

  // Only for owners, as whoever has the link can pass it on.
  server.signedIn("GET /api/properties/:property/guest-link", ({ user }, _, { property }) => {
    requireOwner(store, user.id, property!);
    return json({ token: linkOf(property!)?.token ?? null });
  });
  // If there is one already, it stays: another owner may have printed it.
  server.signedIn("PUT /api/properties/:property/guest-link", ({ user }, _, { property }) => {
    requireOwner(store, user.id, property!);
    store.db.all("INSERT INTO guest_links (scope_id, token, created_at) VALUES (?, ?, ?) ON CONFLICT (scope_id) DO NOTHING", property!, randomText(), store.now());
    return json(linkOf(property!));
  });
  server.signedIn("DELETE /api/properties/:property/guest-link", ({ user }, _, { property }) => {
    requireOwner(store, user.id, property!);
    store.db.all("DELETE FROM guest_links WHERE scope_id = ?", property!);
    return nothing();
  });

  /** The property that a link is for. A deleted one has no guests. */
  const propertyOf = (token: string): string => {
    const link = first<{ scope_id: string }>(store.db, "SELECT l.scope_id FROM guest_links l JOIN scopes s ON s.id = l.scope_id WHERE l.token = ? AND s.deleted_at IS NULL", token);
    if (!link) throw new NotFound();
    return link.scope_id;
  };
  const rowsOf = (property: string): Reads => ({
    all: (type) => store.rowsIn(property, type),
    get: (type, id) => store.rowsIn(property, type).find((row) => row.id === id),
  });
  server.routes.add("GET /api/guest/:token", (_, { token }) => {
    const property = propertyOf(token!);
    return json(forGuests(rowsOf(property)));
  });
  // By the id of what has the photo, which has to be in a guide for guests.
  server.routes.add("GET /api/guest/:token/photos/:file", (_, { token, file }) => {
    const upload = photosForGuests(rowsOf(propertyOf(token!))).get(file!);
    if (!upload) throw new NotFound();
    return server.file(upload);
  });
  // The one thing that guests write. It becomes an entity like any other, which
  // reaches everyone in the property.
  server.routes.add("POST /api/guest/:token/reports", async (request, { token }) => {
    const body = await readJson(request, MAX_BODY);
    const [text, from] = [textIn(body, "text").trim(), textIn(body, "from").trim()];
    if (!text || text.length > maxLength.report.text || from.length > maxLength.report.from) throw new Invalid();
    const affected = store.transaction(() => {
      const property = propertyOf(token!);
      const { n } = first<{ n: number }>(store.db, "SELECT count(*) AS n FROM entities WHERE scope_id = ? AND type = 'report' AND fields ->> 'createdAt' > ?", property, store.now() - DAY)!;
      if (n >= MAX_REPORTS) throw new Refusal(429, "too many reports");
      const fields = { text, from, createdAt: store.now() };
      const stamp = store.clock.next();
      store.save({ id: newId(), type: "report", scope: property, fields, stamps: Object.fromEntries(Object.keys(fields).map((name) => [name, stamp])) });
      return store.usersOf(property);
    });
    server.notify(affected);
    return nothing();
  });
}
