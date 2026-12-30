package schema

import "fmt"

// Check reports what's wrong with how types are declared, for apps' tests.
func (s Set) Check() error {
	names := map[string]bool{}
	for _, typ := range s {
		if names[typ.Name] {
			return fmt.Errorf("type %s is declared twice", typ.Name)
		}
		names[typ.Name] = true
		fields := map[string]bool{DeletedField: true, "id": true, "scope": true, "type": true}
		for _, f := range typ.Fields {
			if fields[f.Name] {
				return fmt.Errorf("%s.%s is reserved or declared twice", typ.Name, f.Name)
			}
			fields[f.Name] = true
			if tsType(f.Kind) == "string" && f.Kind != String {
				return fmt.Errorf("%s.%s has unknown kind %q", typ.Name, f.Name, f.Kind)
			}
		}
	}
	return nil
}
