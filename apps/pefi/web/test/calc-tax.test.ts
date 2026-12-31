// The parts of the Tax Tables that have no recorded vectors of their own. The recorded cases of whole households cover them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { taxLookupFor, taxRowsFromSkatteverket, type TaxData, type TaxHome, type TaxRow } from "../src/calc/tax.ts";

const home: TaxHome = { kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING", churchMember: false };

/** Tax data with one table a year, of one row whose tax is the year. */
function data(years: number[], asked: number[] = []): TaxData {
  return {
    tableNumber(_, year) {
      asked.push(year);
      if (!years.includes(year)) throw new Error(`no tax rate found for ${year}`);
      return 31;
    },
    table: (_, year): TaxRow[] => [{ from: 1, to: 0, percent: false, tax: year }],
  };
}

test("a salary is taxed by its year's table, but no later than this year's", () => {
  assert.equal(taxLookupFor(home, 2025, 2026, data([2024, 2025, 2026]))(100), 2025);
  assert.equal(taxLookupFor(home, 2030, 2026, data([2024, 2025, 2026]))(100), 2026);
});

test("a year without a table is taxed by the year before, and no further back", () => {
  const asked: number[] = [];
  assert.equal(taxLookupFor(home, 2030, 2026, data([2024, 2025], asked))(100), 2025);
  assert.deepEqual(asked, [2026, 2025]);
  assert.throws(() => taxLookupFor(home, 2026, 2026, data([2024])), /no tax data for EXEMPELKOMMUN, EXEMPELFÖRSAMLING in 2026 or 2025/);
});

test("a table without rows counts as no table", () => {
  const empty: TaxData = { tableNumber: () => 31, table: (_, year) => (year === 2026 ? [] : [{ from: 1, to: 0, percent: false, tax: year }]) };
  assert.equal(taxLookupFor(home, 2026, 2026, empty)(100), 2025);
});

test("of Skatteverket's rows, a month's amounts come first, then its percentages, and other periods are left out", () => {
  const rows = taxRowsFromSkatteverket([
    { "antal dgr": "30%", "inkomst fr.o.m.": "80001", "inkomst t.o.m.": "", "kolumn 1": "33" },
    { "antal dgr": "14B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "900", "kolumn 1": "5" },
    { "antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "80000", "kolumn 1": "150" },
  ]);
  assert.deepEqual(rows, [
    { from: 1, to: 80000, percent: false, tax: 150 },
    { from: 80001, to: 0, percent: true, tax: 33 },
  ]);
});
