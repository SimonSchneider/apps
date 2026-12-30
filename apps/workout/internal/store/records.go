package store

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/simonschneider/apps/internal/platform/schema"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

// A record is how exports have an entity, and how everything was stored before
// there were entities:
//
//	{"id":"ex-squat","type":"exercise","updatedAt":1767000000000,"deleted":false,"name":"Squat"}
//
// Files with them have to stay readable. web/src/log/records.ts is the other
// implementation, and testdata/records.json holds cases that both must agree on.
type record = map[string]any

// Export is a file with everything in a log, deleted things included.
type Export struct {
	App     string   `json:"app"`
	Version int      `json:"version"`
	Records []record `json:"records"`
}

// LogID returns the id of a person's log.
func LogID(userID string) string { return "log_" + userID }

var uuid = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// entityID returns the id of the entity for a record. It's the same on every
// device, so that an exercise that's added on two of them becomes one.
func entityID(logID, recordID string) string {
	if uuid.MatchString(recordID) {
		return logID + "_" + strings.ReplaceAll(recordID, "-", "")
	}
	h := fnv.New64a()
	h.Write([]byte(recordID))
	return fmt.Sprintf("%s_x%016x", logID, h.Sum64())
}

// recordID is the reverse of entityID.
func recordID(e platform.Entity) string {
	if key := platform.Text(e, "key"); key != "" {
		return key
	}
	hex := e.ID[strings.LastIndexByte(e.ID, '_')+1:]
	if len(hex) != 32 {
		return e.ID
	}
	return strings.Join([]string{hex[:8], hex[8:12], hex[12:16], hex[16:20], hex[20:]}, "-")
}

// isList says which fields hold a JSON array, which records have as such.
func isList(field string) bool { return field == "plan" || field == "exercises" }

// fromRecord returns the entity for a record, or false if it's none that the app
// knows. Values that make no sense are left out.
func fromRecord(logID string, data []byte, now time.Time) (platform.Entity, bool) {
	var r map[string]json.RawMessage
	var id, typeName string
	if json.Unmarshal(data, &r) != nil || json.Unmarshal(r["id"], &id) != nil || json.Unmarshal(r["type"], &typeName) != nil || id == "" {
		return platform.Entity{}, false
	}
	typ, ok := types.Lookup(typeName)
	if !ok || typ.Root {
		return platform.Entity{}, false
	}
	e := platform.Entity{ID: entityID(logID, id), Type: typeName, Scope: logID, Fields: map[string]json.RawMessage{}, Stamps: map[string]string{}}
	for _, f := range typ.Fields {
		if v := fieldValue(f, r[f.Name]); v != nil {
			e.Fields[f.Name] = v
		}
	}
	delete(e.Fields, "key")
	if !uuid.MatchString(id) {
		e.Fields["key"] = encode(id)
	}
	e.Fields[schema.DeletedField] = encode(platform.IsTrue(r["deleted"]))

	var updatedAt float64
	json.Unmarshal(r["updatedAt"], &updatedAt) // missing counts as oldest
	ms := int64(math.Max(0, math.Min(updatedAt, float64(now.UnixMilli()))))
	for name := range e.Fields {
		e.Stamps[name] = fmt.Sprintf("%012x0000-before00", ms)
	}
	return e, true
}

func fieldValue(f schema.Field, raw json.RawMessage) json.RawMessage {
	var err error
	switch {
	case len(raw) == 0 || string(raw) == "null":
		return nil
	case isList(f.Name):
		var ids []string
		if err = json.Unmarshal(raw, &ids); err == nil {
			return encode(string(encode(ids)))
		}
	case f.Kind == schema.Number:
		var n float64
		err = json.Unmarshal(raw, &n)
	case f.Kind == schema.Bool:
		var b bool
		err = json.Unmarshal(raw, &b)
	default:
		var s string
		err = json.Unmarshal(raw, &s)
	}
	if err != nil {
		return nil
	}
	return raw
}

// toRecord is the reverse of fromRecord.
func toRecord(e platform.Entity) record {
	latest := ""
	for _, stamp := range e.Stamps {
		latest = max(latest, stamp)
	}
	r := record{"id": recordID(e), "type": e.Type, "deleted": platform.IsTrue(e.Fields[schema.DeletedField]), "updatedAt": int64(0)}
	if latest != "" {
		r["updatedAt"] = platform.StampTime(latest).UnixMilli()
	}
	typ, _ := types.Lookup(e.Type)
	for _, f := range typ.Fields {
		raw := e.Fields[f.Name]
		text := platform.Text(e, f.Name)
		switch {
		case f.Name == "key":
		case isList(f.Name):
			ids := []string{}
			if json.Unmarshal([]byte(text), &ids) == nil || f.Name == "exercises" {
				r[f.Name] = ids
			}
		case f.Name == "routineId":
			if text != "" {
				r[f.Name] = text
			}
		case f.Kind == schema.String:
			r[f.Name] = text
		case f.Kind == schema.Bool:
			r[f.Name] = platform.IsTrue(raw)
		case f.Name == "endedAt" && (raw == nil || string(raw) == "null"):
			r[f.Name] = nil
		default:
			var n float64
			json.Unmarshal(raw, &n)
			r[f.Name] = n
		}
	}
	return r
}

// encode is json.Marshal as JavaScript does it.
func encode(v any) json.RawMessage {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.Encode(v) // strings, bools and lists of strings always work
	return bytes.TrimSpace(b.Bytes())
}

// Export returns the log of the token's user, and notes that the token was used.
func (s *Store) Export(ctx context.Context, token string) (Export, error) {
	out := Export{App: "workout", Version: 1, Records: []record{}}
	err := s.Tx(ctx, func(tx *sql.Tx) error {
		var userID string
		err := tx.QueryRowContext(ctx, `UPDATE backup_tokens SET used_at = ? WHERE hash = ? RETURNING user_id`, s.Now().UnixMilli(), platform.HashToken(token)).Scan(&userID)
		if errors.Is(err, sql.ErrNoRows) {
			return platform.ErrNotFound
		}
		if err != nil {
			return err
		}
		// A few at a time, as memory is limited on Cloudflare.
		for after := int64(0); ; {
			page, err := platform.Collect(ctx, tx, platform.ScanEntity, `
				SELECT id, type, scope_id, seq, fields, stamps FROM entities
				WHERE scope_id = ? AND seq > ? ORDER BY seq LIMIT 500`, LogID(userID), after)
			if err != nil || len(page) == 0 {
				return err
			}
			for _, e := range page {
				if e.ID != e.Scope {
					out.Records = append(out.Records, toRecord(e))
				}
			}
			after = page[len(page)-1].Seq
		}
	})
	return out, err
}
