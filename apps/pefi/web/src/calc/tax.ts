/**
 * Tax Tables: the tax a month on a monthly income, by Skatteverket's table for
 * a kommun and församling. Column 1 of a table is for salaries, and column 5
 * for föräldrapenning and other benefits, which give no jobbskatteavdrag.
 * Where the tables come from is not decided here: rows and answers are
 * arguments.
 *
 * Every function here throws where pefigo gives an error.
 */
import { tableNumberOf } from "platform/swe/skatteverket.ts";
import { parseFloat64, round, toInt64 } from "./gonum.ts";

/** The column of a Tax Table that an income is taxed by: 1 for a salary, 5 for föräldrapenning. */
export type TaxColumn = 1 | 5;

/** What Skatteverket calls a column. */
export const columnName = (column: TaxColumn): string => `kolumn ${column}`;

/** One row of a Tax Table: the tax of one column on the incomes from `from` up to and including `to`. */
export interface TaxRow {
  from: number;
  /** 0 in the last row, which has no end. */
  to: number;
  /** Whether `tax` is a percentage of the whole income, as above the table's limit, and not kronor. */
  percent: boolean;
  tax: number;
}

/** The tax a month on a monthly income. */
export type TaxLookup = (monthlyIncome: number) => number;

/**
 * The tax on every income by a table's rows, in any order: the amount of the
 * income's row, or the row's percentage of the whole income, and 0 on an income
 * of 0 or less. An income between two rows has the tax of the row before it.
 * Throws for a table without rows, and for one whose rows end at an income.
 */
export function taxLookup(rows: readonly TaxRow[]): TaxLookup {
  if (rows.length === 0) throw new Error("no rows found");
  const sorted = [...rows].sort((a, b) => compare(a.from, b.from));
  const last = sorted.at(-1)!;
  if (last.to !== 0) throw new Error(`no row for incomes above ${last.to}`);
  return (monthlyIncome) => {
    // The income's row is the last one starting at or below it, found as Go's sort.Search does.
    let i = 0;
    let j = sorted.length;
    while (i < j) {
      const h = (i + j) >>> 1;
      if (sorted[h]!.from > monthlyIncome) j = h;
      else i = h + 1;
    }
    const row = sorted[i - 1];
    if (monthlyIncome <= 0 || !row) return 0;
    return row.percent ? (monthlyIncome * row.tax) / 100 : row.tax;
  };
}

/** Go's cmp.Compare, which puts what isn't a number first. */
function compare(a: number, b: number): number {
  if (Number.isNaN(a)) return Number.isNaN(b) ? 0 : -1;
  if (Number.isNaN(b)) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A row as Skatteverket's open data gives it, with its texts. */
export type SkatteverketRow = Readonly<Record<string, string>>;

/** A row of Skatteverket's Tax Tables as a TaxRow, with the tax of a column. "antal dgr" is 30B for a month's amounts and 30% for percentages. */
export function taxRowFromSkatteverket(row: SkatteverketRow, column: TaxColumn = 1): TaxRow {
  const number = (text: string, what: string) => {
    const n = parseFloat64(text);
    if (n === null) throw new Error(`parsing ${what} "${text}"`);
    return n;
  };
  const to = row["inkomst t.o.m."] ?? "";
  return {
    from: number(row["inkomst fr.o.m."] ?? "", "the income from"),
    to: to === "" ? 0 : number(to, "the income to"),
    percent: row["antal dgr"] === "30%",
    tax: number(row[columnName(column)] ?? "", column === 1 ? `the tax of income ${row["inkomst fr.o.m."]}` : `the tax in ${columnName(column)} of income ${row["inkomst fr.o.m."]}`),
  };
}

/** The rows of a month's Tax Table among Skatteverket's, with the tax of a column: the amounts first, then the percentages. Tables for other periods, such as 14 days, are left out. */
export function taxRowsFromSkatteverket(rows: readonly SkatteverketRow[], column: TaxColumn = 1): TaxRow[] {
  return ["30B", "30%"].flatMap((days) => rows.filter((r) => r["antal dgr"] === days).map((r) => taxRowFromSkatteverket(r, column)));
}

/**
 * The number of the Tax Table of a kommun and församling, from the row of
 * Skatteverket's tax rates for them: the total rate with or without the church
 * fee, to the nearest whole number. Skatteverket writes 32,25 or 32.25.
 *
 * A rate that ends in ,50 has the table above it in pefigo, which is what
 * `halfUp` says: 31,50 has table 32. Without it, the table is the one below,
 * as Skatteverket says: 32,50 has table 32, and 32,51 table 33.
 */
export function taxTableNumber(row: SkatteverketRow | undefined, churchMember: boolean, halfUp = true): number {
  if (!row) throw new Error("no tax rate found");
  const field = churchMember ? "summa, inkl. kyrkoavgift" : "summa, exkl. kyrkoavgift";
  const text = row[field];
  if (text === undefined) throw new Error(`field "${field}" not found`);
  const rate = parseFloat64(text.replaceAll(",", "."));
  if (rate === null) throw new Error(`parsing rate "${text}"`);
  return Number(toInt64(halfUp ? round(rate) : tableNumberOf(rate)));
}

/** Where someone is taxed. */
export interface TaxHome {
  kommun: string;
  forsamling: string;
  churchMember: boolean;
}

/** What is known of Skatteverket's tax data. */
export interface TaxData {
  /** The number of the Tax Table of a home in a year. Throws when it isn't known. */
  tableNumber(home: TaxHome, year: number): number;
  /** The rows of a Tax Table of a year with the tax of a column, column 1 unless it says 5. None when there is no such table. Throws when the column isn't known. */
  table(number: number, year: number, column?: TaxColumn): readonly TaxRow[];
}

/** The Tax Table that an income of a year is taxed by. */
export interface TaxedBy {
  table: number;
  year: number;
  /** The year whose table was looked for first, when it is another one: Skatteverket has none for it. */
  insteadOf: number | undefined;
  /** Whether the income is of a later year than this one, whose table isn't out: it is taxed by this year's. */
  later: boolean;
}

/** The tax on every income for a home in a year, and the table it is by. */
export interface TaxTable {
  /** The tax on a salary: column 1. */
  lookup: TaxLookup;
  /** The tax on föräldrapenning, by column 5 of the same table. Throws when the column isn't known. */
  benefit(): TaxLookup;
  taxedBy: TaxedBy;
}

/**
 * The tax on every income for a home in a year, and the table it is by. The
 * table is that of the year, but no later than this year, as later tables
 * aren't out, and of the year before when that year has none. Throws when
 * neither has.
 */
export function taxTableFor(home: TaxHome, year: number, thisYear: number, data: TaxData): TaxTable {
  const effective = Math.min(year, thisYear);
  const errors: string[] = [];
  for (const tryYear of [effective, effective - 1]) {
    try {
      const table = data.tableNumber(home, tryYear);
      const lookup = taxLookup(data.table(table, tryYear));
      return { lookup, benefit: () => taxLookup(data.table(table, tryYear, 5)), taxedBy: { table, year: tryYear, insteadOf: tryYear === effective ? undefined : effective, later: year > thisYear } };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(`no tax data for ${home.kommun}, ${home.forsamling} in ${effective} or ${effective - 1}: ${errors.join("\n")}`);
}

/** The tax on every income for a home in a year: taxTableFor's lookup. */
export function taxLookupFor(home: TaxHome, year: number, thisYear: number, data: TaxData): TaxLookup {
  return taxTableFor(home, year, thisYear, data).lookup;
}
