import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fromRecord, toRecord } from "../src/log/records.ts";

interface Case {
  name: string;
  record: Record<string, unknown>;
  id: string;
  fields?: Record<string, never>;
  back?: Record<string, unknown>;
}
const cases: Case[] = JSON.parse(readFileSync(new URL("../../testdata/records.json", import.meta.url), "utf8"));

for (const c of cases) {
  test(`records: ${c.name}`, () => {
    const got = fromRecord("log_sam", c.record);
    if (!c.id) return assert.equal(got, undefined);
    assert.ok(got);
    assert.equal(got.id, c.id);
    assert.deepEqual(got.fields, c.fields);
    const stamp = `${got.updatedAt.toString(16).padStart(12, "0")}0000-testtest`;
    const stamps = Object.fromEntries(Object.keys(got.fields).map((name) => [name, stamp]));
    assert.deepEqual(toRecord({ id: got.id, type: got.type, scope: "log_sam", fields: got.fields, stamps }), c.back ?? c.record);
  });
}
