package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/simonschneider/apps/apps/chores/internal/due"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

// CalendarLink lets a calendar read one list.
type CalendarLink struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	UsedAt    *int64 `json:"usedAt"` // nil if it never was
}

// CreateCalendar returns a new token, which can't be read again later. Everyone
// who can see a list may make one.
func (s *Store) CreateCalendar(ctx context.Context, userID, list string) (string, error) {
	token, hash := platform.NewToken()
	return token, s.Tx(ctx, func(tx *sql.Tx) error {
		if role, err := platform.RoleIn(ctx, tx, userID, list); err != nil {
			return err
		} else if role == platform.NoRole {
			return platform.ErrNotFound
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO calendars (id, user_id, scope_id, hash, created_at) VALUES (?, ?, ?, ?, ?)`,
			platform.NewID(), userID, list, hash, s.Now().UnixMilli())
		return err
	})
}

// Calendars lists the user's own links to a list, the latest first.
func (s *Store) Calendars(ctx context.Context, userID, list string) (out []CalendarLink, err error) {
	err = s.Tx(ctx, func(tx *sql.Tx) (err error) {
		out, err = platform.Collect(ctx, tx, func(r *sql.Rows, c *CalendarLink) error {
			return r.Scan(&c.ID, &c.CreatedAt, &c.UsedAt)
		}, `SELECT id, created_at, used_at FROM calendars WHERE user_id = ? AND scope_id = ? ORDER BY created_at DESC, id`, userID, list)
		return err
	})
	return out, err
}

// RemoveCalendar stops a link from working.
func (s *Store) RemoveCalendar(ctx context.Context, userID, list, id string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM calendars WHERE id = ? AND user_id = ? AND scope_id = ?`, id, userID, list)
	return err
}

// Calendar is what a calendar gets to know about a list.
type Calendar struct {
	Name   string
	Chores []DueChore
}

// DueChore is a chore that there's something left to do of.
type DueChore struct {
	ID, Name, Link, Due string
}

// Calendar returns the list that a token is for, and notes that it was used.
func (s *Store) Calendar(ctx context.Context, token string) (out Calendar, err error) {
	err = s.Tx(ctx, func(tx *sql.Tx) error {
		var user, list string
		err := tx.QueryRowContext(ctx, `UPDATE calendars SET used_at = ? WHERE hash = ? RETURNING user_id, scope_id`, s.Now().UnixMilli(), platform.HashToken(token)).Scan(&user, &list)
		if errors.Is(err, sql.ErrNoRows) {
			return platform.ErrNotFound
		} else if err != nil {
			return err
		}
		if role, err := platform.RoleIn(ctx, tx, user, list); err != nil {
			return err
		} else if role == platform.NoRole {
			return platform.ErrNotFound
		}
		if err := tx.QueryRowContext(ctx, `SELECT coalesce(fields ->> 'name', '') FROM entities WHERE id = ?`, list).Scan(&out.Name); err != nil {
			return err
		}

		type done struct {
			chore string
			last  due.Done
			count int
		}
		// With max(), SQLite takes the other columns from the row that has it.
		dones, err := platform.Collect(ctx, tx, func(r *sql.Rows, d *done) error {
			return r.Scan(&d.chore, &d.last.Day, &d.last.Due, &d.count)
		}, `
			SELECT coalesce(fields ->> 'chore', ''), max(coalesce(fields ->> 'day', '')), coalesce(fields ->> 'due', ''), count(*)
			FROM entities WHERE scope_id = ? AND type = 'done' AND NOT deleted GROUP BY 1`, list)
		if err != nil {
			return err
		}
		byChore := map[string]done{}
		for _, d := range dones {
			byChore[d.chore] = d
		}

		type chore struct {
			id     string
			fields []byte
		}
		chores, err := platform.Collect(ctx, tx, func(r *sql.Rows, c *chore) error { return r.Scan(&c.id, &c.fields) },
			`SELECT id, fields FROM entities WHERE scope_id = ? AND type = 'chore' AND NOT deleted ORDER BY id`, list)
		if err != nil {
			return err
		}
		for _, c := range chores {
			var f struct {
				Name string `json:"name"`
				Link string `json:"link"`
				due.Chore
			}
			if err := json.Unmarshal(c.fields, &f); err != nil {
				return err
			}
			var last *due.Done
			d, ok := byChore[c.id]
			if ok {
				last = &d.last
			}
			if day := due.Next(f.Chore, last, d.count); day != "" {
				out.Chores = append(out.Chores, DueChore{ID: c.id, Name: f.Name, Link: f.Link, Due: day})
			}
		}
		return nil
	})
	return out, err
}
