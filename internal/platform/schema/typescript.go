package schema

import (
	"fmt"
	"strings"
)

// TypeScript renders the types for the web app.
func (s Set) TypeScript() string {
	var b strings.Builder
	b.WriteString("// Code generated from internal/schema by `make generate`. DO NOT EDIT.\nimport type { Merge } from \"platform/schema.ts\";\n\n")
	b.WriteString("export interface Types {\n")
	for _, t := range s {
		fmt.Fprintf(&b, "  %s: {\n", t.Name)
		for _, f := range t.Fields {
			fmt.Fprintf(&b, "    %s: %s;\n", f.Name, tsType(f.Kind))
		}
		b.WriteString("  };\n")
	}
	b.WriteString("}\n\nexport type TypeName = keyof Types;\n\n")

	b.WriteString("export type RootTypeName =")
	for _, t := range s {
		if t.Root {
			fmt.Fprintf(&b, " | %q", t.Name)
		}
	}
	b.WriteString(";\n\n// This is how the shared code knows them.\ntype AppTypes = Types;\ntype AppRoots = Record<RootTypeName, true>;\n")
	b.WriteString("declare module \"platform/schema.ts\" {\n  interface Types extends AppTypes {}\n  interface RootTypes extends AppRoots {}\n}\n")
	b.WriteString("\n/** Values of fields that were never written, or were set to null. */\n")
	b.WriteString("export const defaults: { [T in TypeName]: Types[T] } = {\n")
	for _, t := range s {
		fmt.Fprintf(&b, "  %s: {", t.Name)
		for i, f := range t.Fields {
			if i > 0 {
				b.WriteString(",")
			}
			fmt.Fprintf(&b, " %s: %s", f.Name, tsDefault(f.Kind))
		}
		b.WriteString(" },\n")
	}
	b.WriteString("};\n\n/** Longest value the server accepts, for use as an input's maxLength. */\n")
	b.WriteString("export const maxLength = {\n")
	for _, t := range s {
		fmt.Fprintf(&b, "  %s: {", t.Name)
		sep := ""
		for _, f := range t.Fields {
			if f.Kind == String {
				fmt.Fprintf(&b, "%s %s: %d", sep, f.Name, f.MaxLength())
				sep = ","
			}
		}
		b.WriteString(" },\n")
	}
	b.WriteString("} as const;\n\n/** How two changes to a field are combined. For all others the last one wins. */\n")
	s.writeFields(&b, "merging", "Merge", func(f Field) string { return string(f.Merge) })
	b.WriteString("\n/** Fields that are worked out from another one, and written together with it. */\n")
	s.writeFields(&b, "workedOutFrom", "string", func(f Field) string { return f.From })
	b.WriteString("\n/** Types that are lines of something, and the field that says of what. */\n")
	b.WriteString("export const partOf: Partial<Record<string, string>> = {")
	sep := ""
	for _, t := range s {
		if t.PartOf != "" {
			fmt.Fprintf(&b, "%s %s: %q", sep, t.Name, t.PartOf)
			sep = ","
		}
	}
	b.WriteString(" };\n")
	return b.String()
}

// writeFields writes a constant with something about the fields that have it.
func (s Set) writeFields(b *strings.Builder, name, typ string, of func(Field) string) {
	fmt.Fprintf(b, "export const %s: Partial<Record<string, Partial<Record<string, %s>>>> = {\n", name, typ)
	for _, t := range s {
		var some []string
		for _, f := range t.Fields {
			if v := of(f); v != "" {
				some = append(some, fmt.Sprintf("%s: %q", f.Name, v))
			}
		}
		if len(some) > 0 {
			fmt.Fprintf(b, "  %s: { %s },\n", t.Name, strings.Join(some, ", "))
		}
	}
	b.WriteString("};\n")
}

func tsType(k Kind) string {
	switch k {
	case Number:
		return "number | null"
	case Bool:
		return "boolean"
	case Ref:
		return "string | null"
	default:
		return "string"
	}
}

func tsDefault(k Kind) string {
	switch k {
	case Bool:
		return "false"
	case String:
		return `""`
	default:
		return "null"
	}
}
