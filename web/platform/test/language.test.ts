import assert from "node:assert/strict";
import { test } from "node:test";
import { pickLanguage } from "../language.ts";

test("the language is the first wanted one that the app has", () => {
  const has = ["en", "sv"] as const;
  assert.equal(pickLanguage(has, ["sv-SE", "en-US"]), "sv");
  assert.equal(pickLanguage(has, ["de", "en-GB", "sv"]), "en");
  assert.equal(pickLanguage(has, [null, "SV"]), "sv");
});

test("what was chosen on the device comes before the browser's languages", () => {
  assert.equal(pickLanguage(["en", "sv"], ["sv", "en-US", "en"]), "sv");
});

test("someone who reads none of them gets the app's first", () => {
  assert.equal(pickLanguage(["en", "sv"], ["de-DE", "fr"]), "en");
  assert.equal(pickLanguage(["sv", "en"], []), "sv");
  // A language that only starts the same isn't it.
  assert.equal(pickLanguage(["en", "sv"], ["svx", "e"]), "en");
});
