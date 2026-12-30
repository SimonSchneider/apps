// Command genschema writes the schema for the shared web tests to stdout:
//
//	go run ./internal/platform/platformtest/genschema > web/platform/test/schema.gen.ts
package main

import (
	"fmt"

	"github.com/simonschneider/apps/internal/platform/platformtest"
)

func main() {
	fmt.Print(platformtest.Types.TypeScript())
}
