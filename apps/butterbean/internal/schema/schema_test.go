package schema

import (
	"os"
	"testing"
)

func TestGeneratedTypeScriptIsCurrent(t *testing.T) {
	got, err := os.ReadFile("../../web/src/schema.gen.ts")
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != Types.TypeScript() {
		t.Fatal("web/src/schema.gen.ts is out of date, run `make generate`")
	}
}

func TestTypesAreWellFormed(t *testing.T) {
	if err := Types.Check(); err != nil {
		t.Error(err)
	}
}
