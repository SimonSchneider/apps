CREATE TABLE users (
    id         TEXT PRIMARY KEY,
    issuer     TEXT NOT NULL,
    subject    TEXT NOT NULL,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (issuer, subject)
) STRICT;

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    -- Removing a passkey signs out the devices that used it.
    passkey_id TEXT REFERENCES passkeys (id) ON DELETE CASCADE
) STRICT;
CREATE INDEX sessions_by_passkey ON sessions (passkey_id);

-- A scope is the unit of sharing. Its id is also the id of its root entity.
CREATE TABLE scopes (
    id         TEXT PRIMARY KEY,
    type       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    deleted_at INTEGER
) STRICT;

-- Who can use a scope: a user directly, or everyone in a household.
-- Roles are ordered: 1 viewer, 2 editor, 3 owner.
CREATE TABLE grants (
    scope_id     TEXT NOT NULL REFERENCES scopes (id),
    user_id      TEXT REFERENCES users (id) ON DELETE CASCADE,
    household_id TEXT REFERENCES scopes (id),
    role         INTEGER NOT NULL CHECK (role BETWEEN 1 AND 3),
    CHECK ((user_id IS NULL) <> (household_id IS NULL)),
    UNIQUE (scope_id, user_id),
    UNIQUE (scope_id, household_id)
) STRICT;
CREATE INDEX grants_by_user ON grants (user_id);
CREATE INDEX grants_by_household ON grants (household_id);

CREATE TABLE invites (
    id         TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    -- NULL for an invitation to an account and nothing else.
    scope_id   TEXT REFERENCES scopes (id),
    role       INTEGER CHECK (role BETWEEN 1 AND 3),
    created_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
) STRICT;

-- Every way a user can reach a live scope. A user may appear more than once
-- per scope; the highest role counts. Through a household, nobody gets more
-- than their role in that household.
CREATE VIEW access AS
SELECT g.scope_id, g.user_id, g.role
FROM grants g
JOIN scopes s ON s.id = g.scope_id AND s.deleted_at IS NULL
WHERE g.user_id IS NOT NULL
UNION ALL
SELECT g.scope_id, m.user_id, min(g.role, m.role)
FROM grants g
JOIN scopes s ON s.id = g.scope_id AND s.deleted_at IS NULL
JOIN scopes h ON h.id = g.household_id AND h.deleted_at IS NULL
JOIN grants m ON m.scope_id = g.household_id AND m.user_id IS NOT NULL;

-- All synced data. fields and stamps are JSON objects keyed by field name;
-- a stamp records when the field was last written, and by which device.
CREATE TABLE entities (
    id       TEXT PRIMARY KEY,
    type     TEXT NOT NULL,
    scope_id TEXT NOT NULL REFERENCES scopes (id),
    seq      INTEGER NOT NULL,
    deleted  INTEGER NOT NULL DEFAULT 0,
    fields   TEXT NOT NULL,
    stamps   TEXT NOT NULL
) STRICT;
CREATE INDEX entities_by_scope ON entities (scope_id, seq);

-- The last sequence number handed out. Bumped on every change to an entity.
CREATE TABLE sync_state (
    id  INTEGER PRIMARY KEY CHECK (id = 1),
    seq INTEGER NOT NULL
) STRICT;
INSERT INTO sync_state (id, seq) VALUES (1, 0);

-- Passkeys, a way to sign in without a login provider. Users who only have
-- those have the issuer "passkey", and their own id as the subject.
CREATE TABLE passkeys (
    id         TEXT PRIMARY KEY, -- chosen by the device, as base64url
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    public_key BLOB NOT NULL,    -- as SubjectPublicKeyInfo
    name       TEXT NOT NULL,    -- the device it was made on
    created_at INTEGER NOT NULL,
    used_at    INTEGER NOT NULL
) STRICT;
CREATE INDEX passkeys_by_user ON passkeys (user_id);

-- What devices were asked to sign, until they answer. For new passkeys it also
-- says whose they will be, and what gives them the right to one.
CREATE TABLE passkey_challenges (
    hash       TEXT PRIMARY KEY,
    purpose    TEXT NOT NULL,
    token_hash TEXT NOT NULL, -- of the invitation or link, if it takes one
    user_id    TEXT NOT NULL, -- empty for signing in
    name       TEXT NOT NULL, -- for a new user
    expires_at INTEGER NOT NULL
) STRICT;

-- Links that let someone add a passkey to their account on another device.
CREATE TABLE passkey_links (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
) STRICT;

-- A restored database can hand out the same sequence number for a different
-- change. Give each position that a device sees a random, JSON-safe handle.
CREATE TABLE sync_cursors (
    seq INTEGER PRIMARY KEY,
    cursor INTEGER NOT NULL UNIQUE,
    issued_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sync_cursors_by_time ON sync_cursors (issued_at);

-- What lets a program download everything a user can see, for a backup.
CREATE TABLE backup_tokens (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    hash       TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    used_at    INTEGER -- NULL if it never was
) STRICT;
CREATE INDEX backup_tokens_by_user ON backup_tokens (user_id);

-- Edits that were combined with others' by what they changed. A device sends an
-- edit again if it didn't get our answer, and "add 300 g" should count once.
CREATE TABLE merged_edits (
    stamp TEXT PRIMARY KEY,
    at    INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX merged_edits_by_time ON merged_edits (at);
