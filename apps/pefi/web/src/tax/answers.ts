/**
 * Skatteverket's tax data as a calculation gets it: the answers that are on
 * this device, as plain data, so that they can go to the Web Worker with the
 * rest of a forecast's input. Nothing here waits or fetches: a calculation
 * goes on with what there is, and is told what was missing.
 */
import { PEFI, type Ways } from "../calc/ways.ts";
import { columnName, taxRowsFromSkatteverket, taxTableNumber, type SkatteverketRow, type TaxColumn, type TaxData, type TaxHome, type TaxRow } from "../calc/tax.ts";

/** What Skatteverket answered, as far as the device has it. */
export interface TaxAnswers {
  /** By rateKey: the row of tax rates of a kommun and församling in a year, or null where Skatteverket has none. */
  readonly rates: Readonly<Record<string, SkatteverketRow | null>>;
  /**
   * By tableKey: the rows of a month's Tax Table of a year, its amounts and
   * then its percentages. None where there's no such table. A table that the
   * device read before föräldrapenning was taxed has column 1 only.
   */
  readonly tables: Readonly<Record<string, readonly SkatteverketRow[]>>;
}

/**
 * Something that a calculation asked and the device has no answer to: the Tax
 * Table number of a home, or a table's rows. With `column`, the table is here
 * without that column, and is to be read again.
 */
export type TaxQuestion = { home: TaxHome; year: number } | { table: number; year: number; column?: 5 };

/** The church fee is no part of it: one row of rates has the rate with it and without. */
export const rateKey = (home: Pick<TaxHome, "kommun" | "forsamling">, year: number): string => `${year}|${home.kommun}|${home.forsamling}`;
export const tableKey = (number: number, year: number): string => `${year}|${number}`;

export const questionKey = (q: TaxQuestion): string => ("table" in q ? `table|${tableKey(q.table, q.year)}${q.column === undefined ? "" : `|${q.column}`}` : `rate|${rateKey(q.home, q.year)}|${q.home.churchMember}`);

/** Whether a table's rows have a column. A table without rows lacks nothing: Skatteverket has none. */
export const hasColumn = (rows: readonly SkatteverketRow[], column: TaxColumn): boolean => rows.every((row) => columnName(column) in row);

/** What `taxDataFrom` returns: the tax data, and what it was asked for and didn't have. */
export interface AnsweredTaxData extends TaxData {
  /**
   * Each question once. While there are any, the calculation's result may
   * change when they're answered: a year whose table is missing is taxed by the
   * year before, as it is when Skatteverket can't be reached in pefigo.
   */
  readonly missing: readonly TaxQuestion[];
}

/** Read once for each answer and column, as a calculation asks for the same table over and over. */
const read: Record<TaxColumn, WeakMap<readonly SkatteverketRow[], TaxRow[]>> = { 1: new WeakMap(), 5: new WeakMap() };

/**
 * The tax data of a calculation, from these answers. Like pefigo's, it throws
 * where there's no tax rate, and has no rows where there's no table. What
 * isn't on the device throws too: a rate, a table, or the column asked for of
 * a table that is here without it. `ways` says which table a rate that ends
 * in ,50 has: without them, the one that pefi counts by.
 */
export function taxDataFrom(answers: TaxAnswers, ways: Ways = PEFI): AnsweredTaxData {
  const missing = new Map<string, TaxQuestion>();
  return {
    get missing() {
      return [...missing.values()];
    },
    tableNumber(home, year) {
      const row = answers.rates[rateKey(home, year)];
      if (row === undefined) {
        const question = { home: { kommun: home.kommun, forsamling: home.forsamling, churchMember: home.churchMember }, year };
        missing.set(questionKey(question), question);
        throw new Error(`the tax rate of ${home.kommun}, ${home.forsamling} in ${year} isn't on this device yet`);
      }
      if (row === null) throw new Error(`no tax rate found for ${home.kommun}/${home.forsamling}/${year}`);
      return taxTableNumber(row, home.churchMember, ways.halfRateRoundsUp);
    },
    table(number, year, column = 1) {
      const rows = answers.tables[tableKey(number, year)];
      if (!rows) {
        const question = { table: number, year };
        missing.set(questionKey(question), question);
        throw new Error(`tax table ${number} of ${year} isn't on this device yet`);
      }
      if (column === 5 && !hasColumn(rows, column)) {
        const question = { table: number, year, column };
        missing.set(questionKey(question), question);
        throw new Error(`${columnName(column)} of tax table ${number} of ${year}, which föräldrapenning is taxed by, isn't on this device yet`);
      }
      let table = read[column].get(rows);
      if (!table) read[column].set(rows, (table = taxRowsFromSkatteverket(rows, column)));
      return table;
    },
  };
}
