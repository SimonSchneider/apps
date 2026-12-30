package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"strings"

	platform "github.com/simonschneider/apps/internal/platform/store"
)

// The tables from before the server was shared with the other apps. The last one
// is what others refer to.
var oldTables = []string{"sessions", "passkeys", "backup_tokens", "challenges", "links", "meta", "records", "users"}

// putAside renames them to old_users and so on.
func putAside(ctx context.Context, _ *platform.Store, tx *sql.Tx) error {
	for _, name := range oldTables {
		if has, err := hasTable(ctx, tx, name); err != nil {
			return err
		} else if !has {
			continue
		}
		if _, err := tx.ExecContext(ctx, `ALTER TABLE `+name+` RENAME TO old_`+name); err != nil {
			return err
		}
	}
	return nil
}

func hasTable(ctx context.Context, tx *sql.Tx, name string) (bool, error) {
	var n int
	err := tx.QueryRowContext(ctx, `SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?`, name).Scan(&n)
	return n > 0, err
}

// copyFromBefore copies what's in them to the new tables: everyone's account,
// ways to sign in and workouts. Links and sign-ins that someone was in the middle
// of are left behind, as they only work for a while anyway. Times were in
// seconds, and hashes in bytes.
func copyFromBefore(ctx context.Context, s *platform.Store, tx *sql.Tx) error {
	if has, err := hasTable(ctx, tx, "old_users"); err != nil || !has {
		return err // a new database
	}
	type user struct {
		old                   int64
		id, issuer, sub, name string
	}
	users, err := platform.Collect(ctx, tx, func(r *sql.Rows, u *user) error { return r.Scan(&u.old, &u.issuer, &u.sub, &u.name) },
		`SELECT id, issuer, sub, name FROM old_users ORDER BY id`)
	if err != nil {
		return err
	}
	now := s.Now()
	for _, u := range users {
		u.id = accountName(u.issuer, u.sub)
		if _, err := tx.ExecContext(ctx, `INSERT INTO users (id, issuer, subject, name, email, created_at) VALUES (?, ?, ?, ?, '', ?)`,
			u.id, u.issuer, u.sub, u.name, now.UnixMilli()); err != nil {
			return err
		}
		if err := copyRecords(ctx, s, tx, u.old, u.id); err != nil {
			return err
		}
	}

	// Older databases lack some of the tables.
	const newID = `(SELECT n.id FROM old_users o JOIN users n ON n.issuer = o.issuer AND n.subject = o.sub WHERE o.id = t.user_id)`
	if has, err := hasTable(ctx, tx, "old_passkeys"); err != nil {
		return err
	} else if has {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO passkeys (id, user_id, public_key, name, created_at, used_at)
			SELECT id, `+newID+`, public_key, name, created_at * 1000, used_at * 1000 FROM old_passkeys t`); err != nil {
			return err
		}
	}
	if has, err := hasTable(ctx, tx, "old_backup_tokens"); err != nil {
		return err
	} else if has {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO backup_tokens (id, user_id, hash, created_at, used_at)
			SELECT id, `+newID+`, lower(hex(hash)), created_at * 1000, nullif(used_at, 0) * 1000 FROM old_backup_tokens t`); err != nil {
			return err
		}
	}
	var withPasskey int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM pragma_table_info('old_sessions') WHERE name = 'passkey_id'`).Scan(&withPasskey); err != nil {
		return err
	}
	passkey, known := `NULL`, `true`
	if withPasskey > 0 {
		// Removing a passkey signs out who used it, so nobody stays signed in with
		// one that's gone.
		passkey, known = `passkey_id`, `(passkey_id IS NULL OR passkey_id IN (SELECT id FROM passkeys))`
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO sessions (token_hash, user_id, created_at, expires_at, passkey_id)
		SELECT lower(hex(token_hash)), `+newID+`, ?, expires_at * 1000, `+passkey+` FROM old_sessions t WHERE `+known, now.UnixMilli())
	return err
}

// copyRecords makes a user's log out of their records.
func copyRecords(ctx context.Context, s *platform.Store, tx *sql.Tx, old int64, userID string) error {
	log, now := LogID(userID), s.Now()
	if _, err := tx.ExecContext(ctx, `INSERT INTO scopes (id, type, created_at) VALUES (?, 'log', ?)`, log, now.UnixMilli()); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO grants (scope_id, user_id, role) VALUES (?, ?, ?)`, log, userID, platform.Owner); err != nil {
		return err
	}
	root := platform.Entity{ID: log, Type: "log", Scope: log,
		Fields: map[string]json.RawMessage{"createdAt": encode(now.UnixMilli())},
		Stamps: map[string]string{"createdAt": s.Clock.Next(now)}}
	if err := platform.Save(ctx, tx, root); err != nil {
		return err
	}

	type row struct{ id, data string }
	copied, unknown := 0, 0
	for after := ""; ; {
		// A few at a time, as memory is limited on Cloudflare.
		page, err := platform.Collect(ctx, tx, func(r *sql.Rows, v *row) error { return r.Scan(&v.id, &v.data) },
			`SELECT id, data FROM old_records WHERE user_id = ? AND id > ? ORDER BY id LIMIT 500`, old, after)
		if err != nil {
			return err
		}
		if len(page) == 0 {
			break
		}
		for _, r := range page {
			e, ok := fromRecord(log, []byte(r.data), now)
			if !ok {
				unknown++
				continue
			}
			if err := platform.Save(ctx, tx, e); err != nil {
				return err
			}
			copied++
		}
		after = page[len(page)-1].id
	}
	slog.Info("moved a log to the new tables", "records", copied, "unknown", unknown)
	return nil
}

// dropBefore drops what putAside kept. If there are records that couldn't be
// copied, they stay, and so do the users that they refer to.
func dropBefore(ctx context.Context, s *platform.Store, tx *sql.Tx) error {
	unknown, err := countUnknown(ctx, s, tx)
	if err != nil {
		return err
	}
	if unknown > 0 {
		slog.Warn("kept old_records, as some of them couldn't be copied", "records", unknown)
	}
	for _, name := range oldTables {
		if unknown > 0 && (name == "records" || name == "users") {
			continue
		}
		if _, err := tx.ExecContext(ctx, `DROP TABLE IF EXISTS old_`+name); err != nil {
			return err
		}
	}
	return nil
}

func countUnknown(ctx context.Context, s *platform.Store, tx *sql.Tx) (int, error) {
	if has, err := hasTable(ctx, tx, "old_records"); err != nil || !has {
		return 0, err
	}
	type row struct {
		user     int64
		id, data string
	}
	unknown := 0
	for last := (row{}); ; { // users are numbered from 1
		page, err := platform.Collect(ctx, tx, func(r *sql.Rows, v *row) error { return r.Scan(&v.user, &v.id, &v.data) },
			`SELECT user_id, id, data FROM old_records WHERE (user_id, id) > (?, ?) ORDER BY user_id, id LIMIT 500`, last.user, last.id)
		if err != nil || len(page) == 0 {
			return unknown, err
		}
		for _, r := range page {
			if _, ok := fromRecord("log_", []byte(r.data), s.Now()); !ok {
				unknown++
			}
		}
		last = page[len(page)-1]
	}
}

// accountName was how clients knew an account. It's the new id, as passkeys have
// it too and say it when they're used.
func accountName(issuer, sub string) string {
	h := sha256.Sum256([]byte(issuer + "\n" + sub))
	return base64.RawURLEncoding.EncodeToString(h[:16])
}

// UseIssuer recognizes people from before by what the login provider calls
// itself now. Its name was stored without a slash at the end.
func (s *Store) UseIssuer(ctx context.Context, issuer string) error {
	if !strings.HasSuffix(issuer, "/") {
		return nil
	}
	_, err := s.DB.ExecContext(ctx, `UPDATE OR IGNORE users SET issuer = ? WHERE issuer = ?`, issuer, strings.TrimRight(issuer, "/"))
	return err
}
