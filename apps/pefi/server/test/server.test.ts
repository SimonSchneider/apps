import assert from "node:assert/strict";
import { test } from "node:test";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

// What every app does is tested in tests/server. This is about whether it's put
// together right.
test("an economy syncs, and a backup has it", async () => {
  const anna = new Person(app, start(app), "Anna");
  await anna.sync(anna.write("economy", "economy-aaa", "economy-aaa", { name: "Home" }));
  const { entities } = await anna.backup<{ entities: unknown[] }>();
  assert.deepEqual(entities, [{ id: "economy-aaa", type: "economy", scope: "economy-aaa", fields: { name: "Home" } }]);
});
