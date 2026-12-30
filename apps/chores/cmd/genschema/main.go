// Command genschema writes the web app's copy of the entity schema to stdout.
package main

import (
	"fmt"

	"github.com/simonschneider/apps/apps/chores/internal/schema"
)

func main() {
	fmt.Print(schema.Types.TypeScript())
}
