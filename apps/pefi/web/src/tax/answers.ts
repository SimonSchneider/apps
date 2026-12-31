/**
 * Skatteverket's tax data as a calculation gets it: the answers that are on
 * this device, as plain data, so that they can go to the Web Worker with the
 * rest of a forecast's input. Nothing here waits or fetches: a calculation
 * goes on with what there is, and is told what was missing.
 */
import { taxRowsFromSkatteverket, taxTableNumber, type SkatteverketRow, type TaxData, type TaxHome, type TaxRow } from "../calc/tax.ts";

/** What Skatteverket answered, as far as the device has it. */
export interface TaxAnswers {
  /** By rateKey: the row of tax rates of a kommun and församling in a year, or null where Skatteverket has none. */
  readonly rates: Readonly<Record<string, SkatteverketRow | null>>;
  /** By tableKey: the rows of a month's Tax Table of a year, its amounts and then its percentages. None where there's no such table. */
  readonly tables: Readonly<Record<string, readonly SkatteverketRow[]>>;
}

/** Something that a calculation asked and the device has no answer to: the Tax Table number of a home, or a table's rows. */
export type TaxQuestion = { home: TaxHome; year: number } | { table: number; year: number };

/** The church fee is no part of it: one row of rates has the rate with it and without. */
export const rateKey = (home: Pick<TaxHome, "kommun" | "forsamling">, year: number): string => `${year}|${home.kommun}|${home.forsamling}`;
export const tableKey = (number: number, year: number): string => `${year}|${number}`;

export const questionKey = (q: TaxQuestion): string => ("table" in q ? `table|${tableKey(q.table, q.year)}` : `rate|${rateKey(q.home, q.year)}|${q.home.churchMember}`);

/** What `taxDataFrom` returns: the tax data, and what it was asked for and didn't have. */
export interface AnsweredTaxData extends TaxData {
  /**
   * Each question once. While there are any, the calculation's result may
   * change when they're answered: a year whose table is missing is taxed by the
   * year before, as it is when Skatteverket can't be reached in pefigo.
   */
  readonly missing: readonly TaxQuestion[];
}

/** Read once for each answer, as a calculation asks for the same table over and over. */
const read = new WeakMap<readonly SkatteverketRow[], TaxRow[]>();

/** The tax data of a calculation, from these answers. Like pefigo's, it throws where there's no tax rate, and has no rows where there's no table. What isn't on the device throws too. */
export function taxDataFrom(answers: TaxAnswers): AnsweredTaxData {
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
      return taxTableNumber(row, home.churchMember);
    },
    table(number, year) {
      const rows = answers.tables[tableKey(number, year)];
      if (!rows) {
        const question = { table: number, year };
        missing.set(questionKey(question), question);
        throw new Error(`tax table ${number} of ${year} isn't on this device yet`);
      }
      let table = read.get(rows);
      if (!table) read.set(rows, (table = taxRowsFromSkatteverket(rows)));
      return table;
    },
  };
}
