// Who has access to a scope, and invitations.
import type { Role } from "../web/platform/sync/protocol.ts";
import { change, first } from "./database.ts";
import { forbidden, Invalid, lastOwner, NotFound } from "./errors.ts";
import { hashToken, newId, newToken } from "./secrets.ts";
import { DAY, EDITOR, OWNER, ROLES, roleName, VIEWER, type Store } from "./store.ts";

const INVITE_TTL = 7 * DAY;

interface Who {
  id: string;
  name: string;
  role: number;
}

/** What someone with an invitation may see. Without a scope it's to an account only. */
export interface Invitation {
  scope: string;
  type: string;
  name: string;
  role: Role | "";
  invitedBy: string;
}

/** Reads a role from a request. */
export function readRole(role: unknown): number {
  const at = ROLES.indexOf(role as Role);
  if (at < 0) throw new Invalid();
  return at + 1;
}

const named = <T extends { role: number }>(row: T) => ({ ...row, role: roleName(row.role) });

/** Who has access to a scope that the user can see. */
export function sharing(store: Store, user: string, scope: string) {
  const { db } = store;
  const role = store.role(user, scope);
  if (!role) throw new NotFound();
  return {
    members: db.all<Who>("SELECT u.id, u.name, g.role FROM grants g JOIN users u ON u.id = g.user_id WHERE g.scope_id = ? ORDER BY g.role DESC, u.name, u.id", scope).map(named),
    households: store.households
      ? db
          .all<Who>(
            `SELECT h.id, coalesce(e.fields ->> 'name', '') AS name, g.role
             FROM grants g JOIN scopes h ON h.id = g.household_id AND h.deleted_at IS NULL JOIN entities e ON e.id = h.id
             WHERE g.scope_id = ? ORDER BY 2, 1`,
            scope,
          )
          .map(named)
      : [],
    // Only owners can do something with them.
    invites: role < OWNER ? [] : db.all<{ id: string; role: number; expiresAt: number }>("SELECT id, role, expires_at AS expiresAt FROM invites WHERE scope_id = ? AND expires_at > ? ORDER BY expires_at, id", scope, store.now()).map(named),
  };
}

/** Returns the token of an invitation, which works once. */
export function createInvite(store: Store, user: string, scope: string, role: number): string {
  return store.transaction(() => {
    requireOwner(store, user, scope);
    const { token, hash } = newToken();
    forgetExpired(store);
    store.db.all("INSERT INTO invites (id, token_hash, scope_id, role, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?)", newId(), hash, scope, role, user, store.now() + INVITE_TTL);
    return token;
  });
}

/** Returns the token of an invitation to an account and nothing else. It's for apps whose table allows one without a scope. */
export function createAccountInvite(store: Store, user: string): string {
  return store.transaction(() => {
    const { token, hash } = newToken();
    forgetExpired(store);
    store.db.all("INSERT INTO invites (id, token_hash, created_by, expires_at) VALUES (?, ?, ?, ?)", newId(), hash, user, store.now() + INVITE_TTL);
    return token;
  });
}

const forgetExpired = (store: Store) => store.db.all("DELETE FROM invites WHERE expires_at <= ?", store.now());

export function deleteInvite(store: Store, user: string, scope: string, invite: string): void {
  store.transaction(() => {
    requireOwner(store, user, scope);
    if (!change(store.db, "DELETE FROM invites WHERE id = ? AND scope_id = ?", invite, scope)) throw new NotFound();
  });
}

/** Finds an invitation that works. It stops working if whoever made it is no longer an owner. */
export function findInvite(store: Store, tokenHash: string): Invitation {
  const row = first<Omit<Invitation, "role"> & { role: number }>(
    store.db,
    `SELECT coalesce(s.id, '') AS scope, coalesce(s.type, '') AS type, coalesce(e.fields ->> 'name', '') AS name, coalesce(i.role, 0) AS role, u.name AS invitedBy
     FROM invites i
     LEFT JOIN scopes s ON s.id = i.scope_id
     LEFT JOIN entities e ON e.id = s.id
     JOIN users u ON u.id = i.created_by
     WHERE i.token_hash = ? AND i.expires_at > ?
       AND (i.scope_id IS NULL OR EXISTS (SELECT 1 FROM access a WHERE a.scope_id = i.scope_id AND a.user_id = i.created_by AND a.role = ?))`,
    tokenHash, store.now(), OWNER,
  );
  if (!row) throw new NotFound();
  return { ...row, role: row.role ? roleName(row.role) : "" };
}

/** Lets someone in who has an account. Returns what they were invited to, and who should hear about it. */
export function acceptInvite(store: Store, user: string, token: string): { invite: Invitation; affected: string[] } {
  return store.transaction(() => {
    const invite = findInvite(store, hashToken(token));
    // They have an account, so one to that is left for someone else.
    return invite.scope ? useInvite(store, user, hashToken(token)) : { invite, affected: [] };
  });
}

/** Gives the user the invitation's role and uses the invitation up. It has to be in a transaction. */
export function useInvite(store: Store, user: string, tokenHash: string): { invite: Invitation; affected: string[] } {
  const { db } = store;
  const invite = findInvite(store, tokenHash);
  const useUp = () => db.all("DELETE FROM invites WHERE token_hash = ?", tokenHash);
  if (!invite.scope) {
    useUp();
    return { invite, affected: [] };
  }
  // Access by way of a household doesn't count: a direct invitation should
  // outlast leaving the household.
  const { direct } = first<{ direct: number }>(db, "SELECT coalesce(max(role), 0) AS direct FROM grants WHERE scope_id = ? AND user_id = ?", invite.scope, user)!;
  const role = readRole(invite.role);
  if (direct >= role) return { invite, affected: [] }; // nothing to gain, so leave it for someone else
  useUp();
  db.all("INSERT INTO grants (scope_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT (scope_id, user_id) DO UPDATE SET role = excluded.role", invite.scope, user, role);
  return { invite, affected: store.usersOf(invite.scope) };
}

// These return who should hear about the change.

/** Changes the role of someone with direct access. */
export const setMemberRole = (store: Store, user: string, scope: string, member: string, role: number): string[] =>
  changeAccess(store, scope, () => {
    requireOwner(store, user, scope);
    return change(store.db, "UPDATE grants SET role = ? WHERE scope_id = ? AND user_id = ?", role, scope, member);
  });

/** Takes away someone's direct access. Anyone may remove themselves, and only owners others. */
export const removeMember = (store: Store, user: string, scope: string, member: string): string[] =>
  changeAccess(store, scope, () => {
    if (user !== member) requireOwner(store, user, scope);
    return change(store.db, "DELETE FROM grants WHERE scope_id = ? AND user_id = ?", scope, member);
  });

/** Gives everyone in one of the user's households access. */
export function shareWithHousehold(store: Store, user: string, scope: string, household: string, role: number): string[] {
  if (role !== VIEWER && role !== EDITOR) throw new Invalid();
  return changeAccess(store, scope, () => {
    requireOwner(store, user, scope);
    store.grantHousehold(user, scope, household, role);
    return 1;
  });
}

export const unshareWithHousehold = (store: Store, user: string, scope: string, household: string): string[] =>
  changeAccess(store, scope, () => {
    requireOwner(store, user, scope);
    return change(store.db, "DELETE FROM grants WHERE scope_id = ? AND household_id = ?", scope, household);
  });

/** Returns everyone who had access before or has it after. f says how many rows it changed. */
function changeAccess(store: Store, scope: string, f: () => number): string[] {
  return store.transaction(() => {
    const before = store.usersOf(scope);
    if (!f()) throw new NotFound();
    if (!first(store.db, "SELECT 1 FROM grants WHERE scope_id = ? AND user_id IS NOT NULL AND role = ?", scope, OWNER)) throw lastOwner();
    return [...before, ...store.usersOf(scope)];
  });
}

/** Throws unless the user is an owner, and says no more than that there is nothing to those who can't see it. */
export function requireOwner(store: Store, user: string, scope: string): void {
  const role = store.role(user, scope);
  if (!role) throw new NotFound();
  if (role < OWNER) throw forbidden();
}
