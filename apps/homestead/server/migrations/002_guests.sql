-- The link that lets guests see what's marked for them in a property, without
-- an account. There is one or none. The secret itself is here, and not only a
-- hash of it, as owners print its code again. It opens nothing that the rest
-- of this database doesn't have.
CREATE TABLE guest_links (
    scope_id   TEXT PRIMARY KEY REFERENCES scopes (id),
    token      TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
) STRICT;
