/** Tables that the shared code looks after by itself, in every app. They're as in the apps' older migrations, where some have them already. */
export const tables = `
-- Programs that may download what a user can see.
CREATE TABLE IF NOT EXISTS backup_tokens (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    hash       TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    used_at    INTEGER -- NULL if it never was
) STRICT;
CREATE INDEX IF NOT EXISTS backup_tokens_by_user ON backup_tokens (user_id);

-- Programs that may read and change what a user can, over MCP, such as Claude.
-- They sign in with OAuth: the user allows one in the app, which gives it a
-- code, and the code gets it an access token and a refresh token.
CREATE TABLE IF NOT EXISTS agent_codes (
    hash         TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_hash  TEXT NOT NULL,
    name         TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    challenge    TEXT NOT NULL, -- PKCE, always S256
    expires_at   INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS agents (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_hash       TEXT NOT NULL,
    name              TEXT NOT NULL,          -- as the program calls itself
    created_at        INTEGER NOT NULL,
    used_at           INTEGER NOT NULL,       -- when it last got tokens
    access_hash       TEXT NOT NULL UNIQUE,
    access_expires_at INTEGER NOT NULL,
    refresh_hash      TEXT NOT NULL UNIQUE,   -- a new one each time it's used
    previous_hash     TEXT UNIQUE,            -- the one before
    expires_at        INTEGER NOT NULL        -- unless it's used before that
) STRICT;
CREATE INDEX IF NOT EXISTS agents_by_user ON agents (user_id);

-- Photos and other files that people added, in an app that takes them. The
-- files themselves are kept elsewhere, by id, see uploads.ts.
CREATE TABLE IF NOT EXISTS uploads (
    id           TEXT PRIMARY KEY,
    type         TEXT NOT NULL,    -- a MIME type
    size         INTEGER NOT NULL, -- in bytes
    user_id      TEXT,             -- who added it. Whoever that was, it stays when they leave.
    created_at   INTEGER NOT NULL,
    unused_since INTEGER           -- NULL while something refers to it
) STRICT;
`;
