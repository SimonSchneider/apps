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

/**
 * The ids of the Transfer Templates that share the moment they were made with
 * another, moment by moment, in the order the table has them. pefigo lists
 * them in the order they were stored, so that order has to come back.
 */
function sameMoment(rows: Row[]): string[][] {
  const moments = new Map<unknown, string[]>();
  for (const row of rows) moments.set(row["created_at"], [...(moments.get(row["created_at"]) ?? []), row["id"] as string]);
  return [...moments.entries()].filter(([, ids]) => ids.length > 1).sort(([a], [b]) => Number(a) - Number(b)).map(([, ids]) => ids);
}

test("every reference export comes back from pefi as it went in", (t) => {
  let count = 0;
  let rows = 0;
  let odd = 0;
  let moments = 0;
  let turned = 0;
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
    // Transfer Templates of one moment are in the order pefigo stored them, which the order of their ids often isn't.
    const stored = sameMoment(c.export.tables["transfer_template"]!);
    assert.deepEqual(sameMoment(back.tables["transfer_template"]!), stored, `${c.name}: Transfer Templates of one moment`);
    moments += stored.length;
    turned += stored.filter((ids) => ids.some((id, i) => i > 0 && id < ids[i - 1]!)).length;
    // The sum that an import is checked against is the same from pefigo's rows and from pefi's.
    assert.ok(sameLatest(latestInBook(book), converted.latest), `${c.name}: latest balances`);
    assert.equal(latestInBook(book).total, converted.latest.total, c.name);
    count++;
  }
  assert.equal(count, 476);
  // Without any that the ids would put in another order, this would prove nothing.
  assert.ok(turned > 0);
  t.diagnostic(`${count} exports, ${rows} rows, ${odd} patterns that are none, ${moments} moments with several Transfer Templates, ${turned} of them not in the order of their ids`);
});
