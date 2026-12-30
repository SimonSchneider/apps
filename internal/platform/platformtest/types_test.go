package platformtest

import (
	"os"
	"testing"
)

func TestTypes(t *testing.T) {
	if err := Types.Check(); err != nil {
		t.Error(err)
	}
	got, err := os.ReadFile("../../../web/platform/test/schema.gen.ts")
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != Types.TypeScript() {
		t.Error("web/platform/test/schema.gen.ts is out of date, genschema/main.go says how to make it")
	}
}
