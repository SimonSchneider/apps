package auth

import (
	"reflect"
	"testing"
)

func TestApp(t *testing.T) {
	if app.ID != "butterbean" {
		t.Error("another id signs everyone out, as their cookies start with it")
	}
	texts := reflect.ValueOf(app.Texts)
	for i := range texts.NumField() {
		if texts.Field(i).String() == "" {
			t.Errorf("%s is missing", texts.Type().Field(i).Name)
		}
	}
}
