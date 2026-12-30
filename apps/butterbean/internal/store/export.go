package store

import (
	"context"
	"database/sql"
	"encoding/json"

	platform "github.com/simonschneider/apps/internal/platform/store"
)

// Export is what the web app's export file says before the photos. The type
// Contents in web/src/transfer.ts is the same.
type Export struct {
	platform.Export
	Photos []SavedPhoto `json:"photos"`
}

// SavedPhoto says what there is to download.
type SavedPhoto struct {
	ID   string `json:"id"`
	Type string `json:"type"`
	Size int64  `json:"size"`
}

// Export returns everything that the token's user can see, as exportFile in
// web/src/transfer.ts does, and notes that the token was used.
func (s *Store) Export(ctx context.Context, token string) (out Export, err error) {
	wanted := map[string]bool{}
	out.Export, err = s.Store.Export(ctx, token, func(user, scopeType string, all []platform.SavedEntity) []platform.SavedEntity {
		kept := all[:0]
		for _, e := range all {
			// An overwritten edit is about what's decided soon, and what others
			// answered in swipe mode only matters to them.
			if e.Type == "overwritten" || e.Type == "swipe" && fieldText(e.Fields["user"]) != user {
				continue
			}
			kept = append(kept, e)
			if photo := fieldText(e.Fields["photo"]); e.Type == "recipe" && photo != "" {
				wanted[photo] = true
			}
		}
		if scopeType == "tastes" && len(kept) < 2 {
			return nil // there's nothing in it
		}
		return kept
	})
	if err != nil {
		return Export{}, err
	}
	err = s.Tx(ctx, func(tx *sql.Tx) error {
		photos, err := platform.Collect(ctx, tx, func(r *sql.Rows, p *SavedPhoto) error { return r.Scan(&p.ID, &p.Type, &p.Size) },
			`SELECT id, type, length(data) FROM photos ORDER BY id`)
		out.Photos = []SavedPhoto{}
		for _, p := range photos {
			if wanted[p.ID] {
				out.Photos = append(out.Photos, p)
			}
		}
		return err
	})
	return out, err
}

func fieldText(raw json.RawMessage) string {
	var s string
	_ = json.Unmarshal(raw, &s) // anything else counts as missing
	return s
}
