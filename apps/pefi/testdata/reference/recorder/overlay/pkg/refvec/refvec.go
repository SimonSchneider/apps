// Package refvec writes the function-level vectors of the pefi reference recorder. It is not part of
// pefigo: record.sh adds it. A vector is the input of one of pefigo's building blocks and what pefigo's
// own code answers.
package refvec

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
)

// OutEnv names the directory the recorder writes to. The vectors go to its "vectors" directory.
const OutEnv = "PEFI_REFERENCE_OUT"

// Recording reports whether vectors are being recorded. A test that writes them skips without it.
func Recording() bool {
	return os.Getenv(OutEnv) != ""
}

// Num is a number of a vector. Like every number of the reference it has float64's full precision.
// NaN and the infinities, which JSON has no numbers for, are the strings "NaN", "Infinity" and
// "-Infinity".
type Num float64

func (n Num) MarshalJSON() ([]byte, error) {
	switch f := float64(n); {
	case math.IsNaN(f):
		return []byte(`"NaN"`), nil
	case math.IsInf(f, 1):
		return []byte(`"Infinity"`), nil
	case math.IsInf(f, -1):
		return []byte(`"-Infinity"`), nil
	default:
		return json.Marshal(f)
	}
}

// Nums are fs as Nums.
func Nums(fs ...float64) []Num {
	out := make([]Num, len(fs))
	for i, f := range fs {
		out[i] = Num(f)
	}
	return out
}

// Err is err's text, or "" without one.
func Err(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// Panic runs f and returns what it panicked with, as "panic: ...", or "" when it didn't.
func Panic(f func()) (text string) {
	defer func() {
		if r := recover(); r != nil {
			text = fmt.Sprintf("panic: %v", r)
		}
	}()
	f()
	return ""
}

// Section is one named list of vectors in a file.
type Section struct {
	Name    string
	About   string
	Vectors any // a slice
}

// Write writes the vector file name.json: an object with "about", and for every section its name with
// {"about", "vectors"}. Every vector is on a line of its own, so two recordings are easy to compare.
func Write(name, about string, sections ...Section) error {
	dir := filepath.Join(os.Getenv(OutEnv), "vectors")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	var buf bytes.Buffer
	buf.WriteString(`{"about": ` + quote(about))
	for _, section := range sections {
		buf.WriteString(",\n" + quote(section.Name) + `: {"about": ` + quote(section.About) + `, "vectors": [`)
		vectors := reflect.ValueOf(section.Vectors)
		if vectors.Kind() != reflect.Slice {
			return fmt.Errorf("%s.%s: the vectors are not a slice", name, section.Name)
		}
		if vectors.Len() == 0 {
			return fmt.Errorf("%s.%s: no vectors", name, section.Name)
		}
		for i := 0; i < vectors.Len(); i++ {
			line, err := marshal(vectors.Index(i).Interface())
			if err != nil {
				return fmt.Errorf("%s.%s: %w", name, section.Name, err)
			}
			if i > 0 {
				buf.WriteString(",")
			}
			buf.WriteString("\n")
			buf.Write(line)
		}
		buf.WriteString("\n]}")
	}
	buf.WriteString("\n}\n")
	return os.WriteFile(filepath.Join(dir, name+".json"), buf.Bytes(), 0o644)
}

func quote(s string) string {
	b, err := marshal(s)
	if err != nil {
		return strconv.Quote(s)
	}
	return string(b)
}

// marshal is json.Marshal without the escaping of <, > and &.
func marshal(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(buf.Bytes(), "\n"), nil
}
