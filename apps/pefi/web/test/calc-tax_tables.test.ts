import assert from "node:assert/strict";
import { taxLookup, taxRowFromSkatteverket, taxTableNumber, type TaxRow } from "../src/calc/tax.ts";
import { answerOrError, keys, num, numbers, same, table31, taxRow, vectors } from "./calc-vectors.ts";

const file = vectors("tax_tables");

const lookup31 = taxLookup(table31());

file.section("lookup_table_31_2025", (vector) => {
  const [income, tax] = numbers(vector, 2) as [number, number];
  same(lookup31(income), tax);
});

file.section("lookup", (vector) => {
  const v = keys<{ rows: unknown[]; incomes?: unknown[]; taxes?: unknown[]; error?: string }>(vector, ["rows"], ["incomes", "taxes", "error"]);
  answerOrError(
    v,
    ["incomes", "taxes"],
    () => taxLookup(v.rows.map(taxRow)),
    (lookup) => {
      assert.ok(v.incomes && v.taxes && v.incomes.length === v.taxes.length && v.incomes.length > 0);
      for (const [i, income] of v.incomes.entries()) same(lookup(num(income)), v.taxes[i], `the tax on ${income}`);
    },
  );
});

function asList(row: TaxRow): number[] {
  return [row.from, row.to, row.percent ? 1 : 0, row.tax];
}

file.section("skatteverket_row", (vector) => {
  const v = keys<{ row: Record<string, string>; parsed?: unknown; error?: string }>(vector, ["row"], ["parsed", "error"]);
  answerOrError(
    v,
    ["parsed"],
    () => taxRowFromSkatteverket(v.row),
    (row) => {
      const want = numbers(v.parsed, 4);
      for (const [i, n] of asList(row).entries()) same(n, want[i]);
    },
  );
});

file.section("table_number", (vector) => {
  // row is null when Skatteverket answers with no rows.
  const v = keys<{ row: Record<string, string> | null; church_member: boolean; number?: number; error?: string }>(vector, ["row", "church_member"], ["number", "error"]);
  answerOrError(
    v,
    ["number"],
    () => taxTableNumber(v.row ?? undefined, v.church_member),
    (number) => same(number, v.number),
  );
});

file.done();
