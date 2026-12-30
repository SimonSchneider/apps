import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as schema from "../src/schema.gen.ts";
import { merge } from "platform/sync/merge.ts";
import type { Fields } from "platform/sync/protocol.ts";

interface Case {
  name: string;
  fields: Fields;
  stamps: Record<string, string>;
  writes: { stamp: string; fields: Fields }[];
  want: Fields;
}

const cases: Case[] = JSON.parse(readFileSync(new URL("../../testdata/merge.json", import.meta.url), "utf8"));

for (const c of cases) {
  test(`merge: ${c.name}`, () => {
    // Arrival order must not matter, nor must a retry.
    for (const writes of [c.writes, c.writes.toReversed(), [...c.writes.toReversed(), ...c.writes]]) {
      const entity = { type: "child", fields: { ...c.fields }, stamps: { ...c.stamps } };
      for (const w of writes) merge(schema, entity, w);
      assert.deepEqual(entity.fields, c.want);
    }
  });
}
