// What a program with a backup token gets: what the web app's export file says
// before the photos, as exportFile in web/src/transfer.ts makes it.
import { exportAll, type Export } from "../../../server/backups.ts";
import type { Store } from "../../../server/store.ts";

/** Says what there is to download. */
export interface SavedPhoto {
  id: string;
  type: string;
  size: number;
}

export function backup(store: Store, user: string): Export & { photos: SavedPhoto[] } {
  const all = exportAll(store, user);
  // An overwritten edit is about what's decided soon, and what others answered
  // in swipe mode only matters to them.
  const kept = all.entities.filter((e) => e.type !== "overwritten" && (e.type !== "swipe" || e.fields["user"] === user));
  const used = new Set(kept.filter((e) => e.id !== e.scope).map((e) => e.scope));
  const empty = new Set(kept.filter((e) => e.type === "tastes" && !used.has(e.id)).map((e) => e.id));
  const wanted = new Set(kept.map((e) => e.type === "recipe" && e.fields["photo"]));
  return {
    ...all,
    entities: kept.filter((e) => !empty.has(e.scope)),
    households: Object.fromEntries(Object.entries(all.households).filter(([scope]) => !empty.has(scope))),
    photos: store.db.all<SavedPhoto>("SELECT id, type, length(data) AS size FROM photos ORDER BY id").filter((p) => wanted.has(p.id)),
  };
}
