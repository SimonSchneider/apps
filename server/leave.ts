// Deleting an account. What other people use stays with them.
import { first } from "./database.ts";
import { MINUTE, OWNER, type Store } from "./store.ts";

/** How long after signing in someone may delete their account: a device that was left somewhere shouldn't be enough. */
export const RECENT = 10 * MINUTE;

/** Something that someone else takes over, as nobody else owns it. */
export interface Handover {
  type: string;
  name: string;
  /** Who gets it. */
  to: string;
}

interface Owned {
  id: string;
  type: string;
  name: string;
  /** Who takes over, or null if nobody else can see it. */
  heir: string | null;
}

/**
 * What only this user owns. The heir is whoever else may do the most with it,
 * and had an account first. They may have access through a household.
 */
const owned = (store: Store, user: string): Owned[] =>
  store.db.all<Owned>(
    `SELECT s.id, s.type, coalesce(e.fields ->> 'name', '') AS name,
       (SELECT a.user_id FROM access a JOIN users u ON u.id = a.user_id
        WHERE a.scope_id = s.id AND a.user_id <> ? GROUP BY a.user_id ORDER BY max(a.role) DESC, u.created_at, u.id LIMIT 1) AS heir
     FROM grants g JOIN scopes s ON s.id = g.scope_id AND s.deleted_at IS NULL LEFT JOIN entities e ON e.id = s.id
     WHERE g.user_id = ? AND g.role = ?
       AND NOT EXISTS (SELECT 1 FROM grants o WHERE o.scope_id = s.id AND o.user_id <> ? AND o.role = ?)
     ORDER BY s.created_at, s.id`,
    user, user, OWNER, user, OWNER,
  );

/** What would go to others if the user left now. */
export const handovers = (store: Store, user: string): Handover[] =>
  owned(store, user).flatMap(({ type, name, heir }) => (heir ? [{ type, name, to: first<{ name: string }>(store.db, "SELECT name FROM users WHERE id = ?", heir)!.name }] : []));

/**
 * Deletes a user, and everything that nobody else can see. Returns who should
 * hear about it: everyone they shared something with.
 */
export function deleteAccount(store: Store, user: string): string[] {
  const { db } = store;
  return store.transaction(() => {
    const affected = db.all<{ scope_id: string }>("SELECT scope_id FROM grants WHERE user_id = ?", user).flatMap(({ scope_id }) => store.usersOf(scope_id));
    for (const { id, heir } of owned(store, user)) {
      if (heir) db.all("INSERT INTO grants (scope_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT (scope_id, user_id) DO UPDATE SET role = excluded.role", id, heir, OWNER);
      else erase(store, id);
    }
    db.all("DELETE FROM passkey_challenges WHERE user_id = ?", user);
    db.all("DELETE FROM users WHERE id = ?", user); // and with it whatever else is theirs, such as sessions and tokens
    return affected.filter((id) => id !== user);
  });
}

/** Leaves only the id, as ids are never used again. */
function erase({ db, households, now }: Store, scope: string): void {
  db.all("DELETE FROM entities WHERE scope_id = ? AND id <> ?", scope, scope);
  db.all("UPDATE entities SET deleted = 1, fields = '{\"deleted\":true}', stamps = '{}' WHERE id = ?", scope);
  db.all("DELETE FROM invites WHERE scope_id = ?", scope);
  db.all("DELETE FROM grants WHERE scope_id = ?", scope);
  if (households) db.all("DELETE FROM grants WHERE household_id = ?", scope);
  db.all("UPDATE scopes SET deleted_at = ? WHERE id = ?", now(), scope);
}
