// Photos of recipes. They aren't entities, as they're large: recipes only have
// their ids, and devices get each photo when they show it.
import { first } from "../../../server/database.ts";
import { Invalid, NotFound } from "../../../server/errors.ts";
import { DAY, isId, type Store } from "../../../server/store.ts";

/** An image in a format that browsers show. */
export interface Photo {
  /** A MIME type. */
  type: string;
  data: Uint8Array;
}

/**
 * How long a photo outlives its last recipe. Deleting a recipe can be undone,
 * and a device may be offline for a while between uploading a photo and saying
 * what it belongs to.
 */
const UNUSED_LIFE = 30 * DAY;

/**
 * Keeps a photo under an id that the device made up. A photo never changes, so
 * adding it again does nothing. Returns the users who can see a recipe with
 * this photo, and may have looked for it already.
 */
export function addPhoto({ db, now }: Store, id: string, { type, data }: Photo): string[] {
  if (!isId(id)) throw new Invalid();
  db.all("INSERT INTO photos (id, type, created_at, data) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", id, type, now(), data);
  return db.all<{ user_id: string }>(
    `SELECT DISTINCT a.user_id FROM entities e JOIN access a ON a.scope_id = e.scope_id
     WHERE e.type = 'recipe' AND NOT e.deleted AND json_extract(e.fields, '$.photo') = ?`,
    id,
  ).map((row) => row.user_id);
}

/** Gives a photo to anyone who knows its id. The ids are random, so only those who have seen a recipe with the photo do. */
export function readPhoto({ db }: Store, id: string): Photo {
  const photo = first<{ type: string; data: Uint8Array }>(db, "SELECT type, data FROM photos WHERE id = ?", id);
  if (!photo) throw new NotFound();
  return photo;
}

/**
 * Deletes photos that no recipe has had for a while. It has to run regularly,
 * as it's also what notices that a photo isn't used.
 */
export function deleteUnusedPhotos(store: Store): void {
  const { db } = store;
  const now = store.now();
  store.transaction(() => {
    db.all(
      `WITH used AS (
         SELECT json_extract(e.fields, '$.photo') AS id
         FROM entities e JOIN scopes s ON s.id = e.scope_id
         WHERE e.type = 'recipe' AND NOT e.deleted AND s.deleted_at IS NULL AND json_extract(e.fields, '$.photo') IS NOT NULL
       )
       UPDATE photos SET unused_since = CASE WHEN unused_since IS NULL THEN ? END
       WHERE (unused_since IS NULL) = (id NOT IN (SELECT id FROM used))`,
      now,
    );
    db.all("DELETE FROM photos WHERE unused_since < ?", now - UNUSED_LIFE);
  });
}
