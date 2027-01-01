// Programs that download what a user can see, and nothing else, with a token.
import type { Fields } from "../web/platform/sync/protocol.ts";
import { first } from "./database.ts";
import { NotFound } from "./errors.ts";
import { hashToken, newId, newToken } from "./secrets.ts";
import type { Store } from "./store.ts";

export interface BackupToken {
  id: string;
  createdAt: number;
  usedAt: number | null;
}

export function createBackupToken(store: Store, user: string): string {
  const { token, hash } = newToken();
  store.db.all("INSERT INTO backup_tokens (id, user_id, hash, created_at) VALUES (?, ?, ?, ?)", newId(), user, hash, store.now());
  return token;
}

export const backupTokens = (store: Store, user: string): BackupToken[] =>
  store.db.all<BackupToken>("SELECT id, created_at AS createdAt, used_at AS usedAt FROM backup_tokens WHERE user_id = ? ORDER BY created_at DESC, id", user);

export const removeBackupToken = (store: Store, user: string, id: string): void => void store.db.all("DELETE FROM backup_tokens WHERE id = ? AND user_id = ?", id, user);

export const isBackupToken = (store: Store, token: string): boolean => !!first(store.db, "SELECT 1 FROM backup_tokens WHERE hash = ?", hashToken(token));

/** An entity without the fields that have their default value. */
export interface SavedEntity {
  id: string;
  type: string;
  scope: string;
  fields: Fields;
}

/** What an app's export file says. households has by scope which of the user's households uses it. */
export interface Export {
  user: string;
  entities: SavedEntity[];
  households: Record<string, string>;
}

/** Everything that the token's user can see. It also notes that the token was used. */
export function exportAll(store: Store, token: string): Export {
  const { db } = store;
  return store.transaction(() => {
    const owner = first<{ user_id: string }>(db, "UPDATE backup_tokens SET used_at = ? WHERE hash = ? RETURNING user_id", store.now(), hashToken(token));
    if (!owner) throw new NotFound();
    const out: Export = { user: owner.user_id, entities: [], households: {} };
    const household = store.households ? "(SELECT min(g.household_id) FROM grants g WHERE g.scope_id = s.id AND g.household_id IN (SELECT scope_id FROM mine))" : "NULL";
    const scopes = db.all<{ id: string; household: string | null }>(
      `WITH mine AS (SELECT DISTINCT scope_id FROM access WHERE user_id = ?)
       SELECT s.id, ${household} AS household FROM mine JOIN scopes s ON s.id = mine.scope_id ORDER BY s.created_at, s.id`,
      out.user,
    );
    for (const scope of scopes) {
      let any = false;
      for (const row of db.all<{ id: string; type: string; fields: string }>("SELECT id, type, fields FROM entities WHERE scope_id = ? AND NOT deleted ORDER BY seq", scope.id)) {
        const type = store.type(row.type);
        if (!type) continue;
        const all: Fields = JSON.parse(row.fields);
        const fields = Object.entries(type.fields).flatMap(([name, f]) => ((all[name] ?? f.default) === f.default ? [] : [[name, all[name]!]]));
        out.entities.push({ id: row.id, type: row.type, scope: scope.id, fields: Object.fromEntries(fields) });
        any = true;
      }
      if (any && scope.household) out.households[scope.id] = scope.household;
    }
    return out;
  });
}
