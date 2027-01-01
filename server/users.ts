// People who have signed in, their sessions, and their passkeys.
import { change, first } from "./database.ts";
import { found, Invalid, NotFound, Refusal } from "./errors.ts";
import { hashToken, newId, newToken } from "./secrets.ts";
import { findInvite, useInvite } from "./sharing.ts";
import { DAY, MINUTE, type Store } from "./store.ts";

export interface User {
  id: string;
  name: string;
  email: string;
}

/** Stands in for the login provider of users who only have passkeys. Real issuers are addresses. */
const PASSKEY_ISSUER = "passkey";

const CHALLENGE_TTL = 5 * MINUTE;
/** For people who have both devices at hand. */
export const DEVICE_LINK_TTL = 10 * MINUTE;
/** For links that have to be sent to someone. */
export const RECOVERY_LINK_TTL = DAY;

/** Notes a sign-in. A person goes by the provider's issuer and subject, never by email, which can change hands. */
export function signedInBy(store: Store, issuer: string, subject: string, name: string, email: string): User {
  const { id } = first<{ id: string }>(
    store.db,
    `INSERT INTO users (id, issuer, subject, name, email, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (issuer, subject) DO UPDATE SET name = excluded.name, email = excluded.email RETURNING id`,
    newId(), issuer, subject, name, email, store.now(),
  )!;
  return { id, name, email };
}

/** The users with this name, email address or id. */
export const findUsers = (store: Store, who: string): User[] =>
  store.db.all<User>("SELECT id, name, email FROM users WHERE id = ? OR name = ? COLLATE NOCASE OR email = ? COLLATE NOCASE ORDER BY created_at, id", who, who, who);

/** Returns the token of a new session, and notes which passkey was used, if any. */
export function createSession(store: Store, user: string, ttl: number, passkey: string | null = null): string {
  const { token, hash } = newToken();
  store.db.all("DELETE FROM sessions WHERE expires_at <= ?", store.now());
  store.db.all("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, passkey_id) VALUES (?, ?, ?, ?, ?)", hash, user, store.now(), store.now() + ttl, passkey);
  return token;
}

export function findSession(store: Store, token: string): { user: User; created: number; expires: number } | undefined {
  const row = first<User & { created: number; expires: number }>(
    store.db,
    "SELECT u.id, u.name, u.email, s.created_at AS created, s.expires_at AS expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    hashToken(token), store.now(),
  );
  return row && { user: { id: row.id, name: row.name, email: row.email }, created: row.created, expires: row.expires };
}

export const deleteSession = (store: Store, token: string): void => void store.db.all("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));

/**
 * Signs out all of a user's devices but the one with this token. Whatever such
 * a device may have started, to get in again another way, stops working too.
 */
export function deleteOtherSessions(store: Store, user: string, token: string): void {
  store.transaction(() => {
    store.db.all("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", user, hashToken(token));
    forgetStarted(store, user);
  });
}

function forgetStarted(store: Store, user: string): void {
  store.db.all("DELETE FROM passkey_links WHERE user_id = ?", user);
  store.db.all("DELETE FROM passkey_challenges WHERE user_id = ?", user);
}

// Passkeys

export interface Passkey {
  id: string;
  name: string;
  createdAt: number;
  usedAt: number;
}

/**
 * What a challenge is for, and so what entitles someone to it: the first
 * account, a new one for someone who was invited, another passkey on a device
 * that isn't signed in, or one on a device that is.
 */
type Purpose = "signin" | "setup" | "invite" | "link" | "add";

/** What they want to do. token is that of the invitation or link. */
export type Wish = { purpose: "signin" } | { purpose: "setup"; name: string } | { purpose: "invite"; name: string; token: string } | { purpose: "link"; token: string } | { purpose: "add"; user: User };

interface Challenge {
  purpose: Purpose;
  token_hash: string;
  user_id: string;
  name: string;
  expires_at: number;
}

export const needsSetup = (store: Store): boolean => !first(store.db, "SELECT 1 FROM users LIMIT 1");

/** Returns something for a device to sign, once. For a new passkey it also says whose it will be. */
export function createChallenge(store: Store, wish: Wish): { challenge: string; user: User } {
  return store.transaction(() => {
    const tokenHash = hashToken("token" in wish ? wish.token : "");
    let user: User = { id: "", name: "", email: "" };
    if (wish.purpose === "add") user = wish.user;
    else if (wish.purpose === "link") user = findLink(store, tokenHash);
    else if (wish.purpose !== "signin") {
      const name = wish.name.trim();
      if (!name || [...name].length > 100) throw new Invalid();
      if (wish.purpose === "invite") findInvite(store, tokenHash);
      else if (!needsSetup(store)) throw new NotFound();
      user = { id: newId(), name, email: "" };
    }
    const { token, hash } = newToken();
    store.db.all("DELETE FROM passkey_challenges WHERE expires_at <= ?", store.now());
    store.db.all("INSERT INTO passkey_challenges (hash, purpose, token_hash, user_id, name, expires_at) VALUES (?, ?, ?, ?, ?, ?)", hash, wish.purpose, tokenHash, user.id, user.name, store.now() + CHALLENGE_TTL);
    return { challenge: token, user };
  });
}

/** Uses a challenge up. Returns nothing unless it still works and is for one of these. */
function takeChallenge(store: Store, challenge: string, ...purposes: Purpose[]): Challenge | undefined {
  const c = first<Challenge>(store.db, "DELETE FROM passkey_challenges WHERE hash = ? RETURNING purpose, token_hash, user_id, name, expires_at", hashToken(challenge));
  return c && purposes.includes(c.purpose) && c.expires_at > store.now() ? c : undefined;
}

/** Uses up the challenge of someone signing in, and returns the passkey that they say they have. */
export function takeSignIn(store: Store, challenge: string, passkey: string): { user: string; publicKey: Uint8Array } | undefined {
  if (!takeChallenge(store, challenge, "signin")) return undefined;
  return first(store.db, "SELECT user_id AS user, public_key AS publicKey FROM passkeys WHERE id = ?", passkey);
}

/** Signs a device in, after its passkey was checked. */
export function passkeySession(store: Store, passkey: string, ttl: number): { token: string; user: User } {
  return store.transaction(() => {
    if (!change(store.db, "UPDATE passkeys SET used_at = ? WHERE id = ?", store.now(), passkey)) throw new NotFound(); // removed just now
    const user = first<User>(store.db, "SELECT u.id, u.name, u.email FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.id = ?", passkey)!;
    return { token: createSession(store, user.id, ttl, passkey), user };
  });
}

/** What came of a new passkey. */
export interface Added {
  user: User;
  /** Of a new session, unless the device was signed in. */
  token?: string;
  /** What a new user was invited to. */
  scope?: string;
  type?: string;
  /** Who should hear about it. */
  affected: string[];
}

/**
 * Stores a passkey that was checked, and uses its challenge up. That also
 * creates the user, if the challenge is for a new one. signedIn is who the
 * device is signed in as, if anyone. Returns nothing if it's too late.
 */
export function addPasskey(store: Store, challenge: string, signedIn: string | undefined, passkey: { id: string; publicKey: Uint8Array; name: string }, ttl: number): Added | undefined {
  const { db } = store;
  return found(() =>
    store.transaction(() => {
      const c = takeChallenge(store, challenge, "setup", "invite", "link", "add");
      if (!c) throw new NotFound();
      let user: User = { id: c.user_id, name: c.name, email: "" };
      let invited: { scope?: string; type?: string; affected: string[] } = { affected: [] };
      if (c.purpose === "add") {
        if (user.id !== signedIn) throw new NotFound();
      } else if (c.purpose === "link") {
        user = findLink(store, c.token_hash);
        db.all("DELETE FROM passkey_links WHERE token_hash = ?", c.token_hash);
      } else {
        if (c.purpose === "setup" && !needsSetup(store)) throw new NotFound();
        db.all("INSERT INTO users (id, issuer, subject, name, email, created_at) VALUES (?, ?, ?, ?, '', ?)", user.id, PASSKEY_ISSUER, user.id, user.name, store.now());
        if (c.purpose === "invite") {
          const { invite, affected } = useInvite(store, user.id, c.token_hash);
          invited = { ...(invite.scope && { scope: invite.scope, type: invite.type }), affected };
        }
      }
      const name = [...(passkey.name.trim() || "Passkey")].slice(0, 50).join("");
      if (!change(db, "INSERT INTO passkeys (id, user_id, public_key, name, created_at, used_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", passkey.id, user.id, passkey.publicKey, name, store.now(), store.now())) {
        throw new Invalid(); // it exists
      }
      return { user, ...invited, ...(c.purpose !== "add" && { token: createSession(store, user.id, ttl, passkey.id) }) };
    }),
  );
}

export const passkeysOf = (store: Store, user: string): Passkey[] =>
  store.db.all<Passkey>("SELECT id, name, created_at AS createdAt, used_at AS usedAt FROM passkeys WHERE user_id = ? ORDER BY created_at, id", user);

/**
 * Removes one of a user's passkeys, and signs out the devices that used it.
 * Whatever such a device may have started, to get in again another way, stops
 * working too. canLogin says whether people can sign in through a login
 * provider too, and last what to tell someone who'd lock themselves out.
 */
export function removePasskey(store: Store, user: string, id: string, canLogin: boolean, last: string): void {
  store.transaction(() => {
    if (!change(store.db, "DELETE FROM passkeys WHERE id = ? AND user_id = ?", id, user)) throw new NotFound();
    forgetStarted(store, user);
    const { issuer } = first<{ issuer: string }>(store.db, "SELECT issuer FROM users WHERE id = ?", user)!;
    if (passkeysOf(store, user).length === 0 && (issuer === PASSKEY_ISSUER || !canLogin)) throw new Refusal(422, last);
  });
}

/** Returns the token of a link that adds a passkey to the user's account, once. */
export function createLink(store: Store, user: string, ttl: number): string {
  const { token, hash } = newToken();
  store.db.all("DELETE FROM passkey_links WHERE expires_at <= ?", store.now());
  store.db.all("INSERT INTO passkey_links (token_hash, user_id, expires_at) VALUES (?, ?, ?)", hash, user, store.now() + ttl);
  return token;
}

/** Whose account a link is for. */
export function findLink(store: Store, tokenHash: string): User {
  const user = first<User>(store.db, "SELECT u.id, u.name, u.email FROM passkey_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ? AND l.expires_at > ?", tokenHash, store.now());
  if (!user) throw new NotFound();
  return user;
}
