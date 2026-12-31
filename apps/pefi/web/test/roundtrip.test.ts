// Every reference export of pefigo, to pefi and back.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { latestInBook, sameLatest } from "../src/model/check.ts";
import { bookOfExport, convert, exported, toPefigo } from "../src/model/pefigo.ts";

const ECONOMY = "00000000-0000-4000-8000-000000000001";
const folder = new URL("../../testdata/reference/cases/", import.meta.url);

type Row = Record<string, unknown>;
interface Case {
  name: string;
  export: { schema_version: string; exported_at: string; tables: Record<string, Row[]> };
}

function* cases(): Generator<Case> {
  for (const name of readdirSync(folder).sort()) {
    if (!name.endsWith(".jsonl")) continue;
    for (const line of readFileSync(new URL(name, folder), "utf8").split("\n")) if (line !== "") yield JSON.parse(line) as Case;
  }
}

/** What identifies a row in its table. */
const keyOf = (row: Row): string => JSON.stringify([row["id"] ?? row["account_id"] ?? row["key"], row["date"] ?? 0]);

/**
 * A table as toPefigo promises to give it back: the rows in the order of their
 * ids, and without the time they were last saved, which only an investment
 * round keeps. The rest has to be the same, value for value.
 */
function promised(table: string, rows: Row[]): Row[] {
  const keyed = table === "account_snapshot" || table === "startup_share_account" || table === "app_setting" ? keyOf : (row: Row) => row["id"] as string;
  return rows
    .map((row) => {
      const { updated_at: saved, ...rest } = row;
      return table === "investment_round" || saved === undefined ? row : rest;
    })
    .sort((a, b) => (keyed(a) < keyed(b) ? -1 : keyed(a) > keyed(b) ? 1 : 0));
}

test("every reference export comes back from pefi as it went in", (t) => {
  let count = 0;
  let rows = 0;
  let odd = 0;
  for (const c of cases()) {
    const converted = convert(c.export, ECONOMY);
    // Some of them have a pattern that is none, on purpose. Nothing else is wrong with any.
    for (const p of converted.problems) {
      assert.equal(p.what, "isn’t a date pattern. It is kept as it is", `${c.name}: ${p.where}`);
      odd += p.rows;
    }
    const book = bookOfExport(converted);
    const back = toPefigo(book);
    assert.equal(back.schema_version, c.export.schema_version, c.name);
    assert.equal(back.exported_at, c.export.exported_at, c.name);
    assert.deepEqual(Object.keys(back.tables).sort(), exported, c.name);
    for (const table of exported) {
      assert.deepEqual(promised(table, back.tables[table]!), promised(table, c.export.tables[table]!), `${c.name}: ${table}`);
      rows += c.export.tables[table]!.length;
    }
    // The sum that an import is checked against is the same from pefigo's rows and from pefi's.
    assert.ok(sameLatest(latestInBook(book), converted.latest), `${c.name}: latest balances`);
    assert.equal(latestInBook(book).total, converted.latest.total, c.name);
    count++;
  }
  assert.equal(count, 476);
  t.diagnostic(`${count} exports, ${rows} rows, ${odd} patterns that are none`);
});
