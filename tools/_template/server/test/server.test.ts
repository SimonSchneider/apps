import assert from "node:assert/strict";
import { test } from "node:test";
import type { Export } from "../../../../server/backups.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

// What every app does is tested in tests/server. This is about whether it's
// put together right.
test("lists are kept, and are in the backup", async () => {
  const anna = new Person(app, start(app), "Anna");
  await anna.sync(anna.write("list", "list-aaa", "list-aaa", { name: "Groceries" }));
  assert.deepEqual((await anna.backup<Export>()).entities.map((e) => e.fields), [{ name: "Groceries" }]);
});
