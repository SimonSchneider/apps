// The link that guests open, which takes no account. It's a secret in an
// address, printed as a QR code. It gives what's marked for guests and nothing
// else: web/src/guests.ts picks it.
import type { Server } from "../../../server/app.ts";
import { first } from "../../../server/database.ts";
import { NotFound } from "../../../server/errors.ts";
import { json, nothing } from "../../../server/http.ts";
import { randomText } from "../../../server/secrets.ts";
import { requireOwner } from "../../../server/sharing.ts";
import { forGuests } from "../web/src/guests.ts";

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
  server.routes.add("GET /api/guest/:token", (_, { token }) => {
    const property = propertyOf(token!);
    return json(forGuests({ all: (type) => store.rowsIn(property, type) }));
  });
}
