import assert from "node:assert/strict";
import { test } from "node:test";
import type { Export } from "../../../../server/backups.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

// What every app does is tested in tests/server. This is about whether it's
// put together right.
test("properties are kept with what's in them, and are in the backup", async () => {
  const anna = new Person(app, start(app), "Anna");
  await anna.sync(
    anna.write("property", "property-aaa", "property-aaa", { name: "The cottage" }),
    anna.write("place", "property-aaa", "place-aaaaa", { name: "Barn", kind: "building", createdAt: 1 }),
    anna.write("thing", "property-aaa", "thing-aaaaa", { name: "Mower", place: "place-aaaaa", createdAt: 2 }),
    anna.write("fact", "property-aaa", "fact-aaaaaa", { about: "thing-aaaaa", label: "Blades", value: "3 of 5938428-02", createdAt: 3 }),
  );
  assert.deepEqual(
    (await anna.backup<Export>()).entities.map((e) => [e.type, e.fields["name"] ?? e.fields["label"]]),
    [["property", "The cottage"], ["place", "Barn"], ["thing", "Mower"], ["fact", "Blades"]],
  );
});
