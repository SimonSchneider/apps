-- Links that let a calendar read when the chores of a list are due. They stop
-- working when whoever made them loses access to the list.
CREATE TABLE calendars (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    scope_id   TEXT NOT NULL REFERENCES scopes (id),
    hash       TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    used_at    INTEGER -- NULL if it never was
) STRICT;
CREATE INDEX calendars_by_user ON calendars (user_id, scope_id);
