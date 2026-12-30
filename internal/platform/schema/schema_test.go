package schema

import (
	"encoding/json"
	"strings"
	"testing"
)

var item = Type{Name: "item", Fields: []Field{
	{Name: "name", Kind: String, Max: 200},
	{Name: "checked", Kind: Bool},
	{Name: "createdAt", Kind: Number},
}}

func TestCheck(t *testing.T) {
	for name, bad := range map[string]Set{
		"type twice":     {item, item},
		"field twice":    {{Name: "a", Fields: []Field{{Name: "b", Kind: Bool}, {Name: "b", Kind: Bool}}}},
		"reserved field": {{Name: "a", Fields: []Field{{Name: "scope", Kind: Ref}}}},
		"unknown kind":   {{Name: "a", Fields: []Field{{Name: "b", Kind: "date"}}}},
	} {
		if bad.Check() == nil {
			t.Errorf("%s: no error", name)
		}
	}
	if err := (Set{item}).Check(); err != nil {
		t.Error(err)
	}
}

func TestValidate(t *testing.T) {
	tests := []struct {
		name, fields string
		ok           bool
	}{
		{"partial", `{"checked":true}`, true},
		{"null resets", `{"name":null}`, true},
		{"deleted is implicit", `{"deleted":true}`, true},
		{"number", `{"createdAt":12.5}`, true},
		{"empty", `{}`, false},
		{"unknown field", `{"nope":1}`, false},
		{"wrong kind", `{"checked":"yes"}`, false},
		{"longest", `{"name":"` + strings.Repeat("ö", 200) + `"}`, true},
		{"too long", `{"name":"` + strings.Repeat("x", 201) + `"}`, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var values map[string]json.RawMessage
			if err := json.Unmarshal([]byte(tt.fields), &values); err != nil {
				t.Fatal(err)
			}
			if err := item.Validate(values); (err == nil) != tt.ok {
				t.Fatalf("ok = %v, err = %v", tt.ok, err)
			}
		})
	}
}
