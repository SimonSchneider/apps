import assert from "node:assert/strict";
import { test } from "node:test";
import { languageOf } from "../language.ts";

const asking = (headers: Record<string, string>) => new Request("https://app.example/", { headers });

test("the browser's first language that the app has is it", () => {
  const has = ["en", "sv"];
  assert.equal(languageOf(asking({ "Accept-Language": "sv-SE,sv;q=0.9,en;q=0.8" }), "app", has), "sv");
  assert.equal(languageOf(asking({ "Accept-Language": "de,en-GB;q=0.8,sv;q=0.7" }), "app", has), "en");
  assert.equal(languageOf(asking({ "Accept-Language": "en;q=0.5, sv;q=0.9" }), "app", has), "sv");
});

test("what someone chose in the app comes first, if the app has it", () => {
  const has = ["en", "sv"];
  assert.equal(languageOf(asking({ "Accept-Language": "en-US", Cookie: "app_session=x; app_language=sv" }), "app", has), "sv");
  assert.equal(languageOf(asking({ "Accept-Language": "en-US", Cookie: "app_language=fi" }), "app", has), "en");
  // Another app's choice on the same computer isn't this one's.
  assert.equal(languageOf(asking({ "Accept-Language": "en-US", Cookie: "other_language=sv" }), "app", has), "en");
});

test("someone who wants none of them gets no language", () => {
  assert.equal(languageOf(asking({ "Accept-Language": "de-DE,fr;q=0.5" }), "app", ["en", "sv"]), undefined);
  assert.equal(languageOf(asking({}), "app", ["en", "sv"]), undefined);
  assert.equal(languageOf(asking({ "Accept-Language": "sv;q=0" }), "app", ["sv"]), undefined);
});
