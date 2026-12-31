// What income costs in tax, by Skatteverket's tax rates and monthly tax tables.
// platform/swe/skatteverket.ts reads those, and keeps them for a week.
import { cached, latestRates, tableRows, type Rates } from "platform/swe/skatteverket.ts";

/**
 * Rows of a tax table by monthly income. Column 1 has the tax on salaries, and
 * column 5 that on benefits such as föräldrapenning, which don't give the tax
 * credit for work, jobbskatteavdrag.
 */
export type TaxTable = { from: number; to: number; col1: number; col5: number }[];

export interface TaxHome {
  kommun: string;
  forsamling: string;
  churchTax: boolean;
}

function lookUp(monthly: number, table: TaxTable, column: "col1" | "col5"): number {
  const amount = Math.round(monthly);
  if (amount <= 0 || table.length === 0) return 0;
  const row = table.findLast((r) => r.from <= amount) ?? table[0]!;
  // For high incomes, the tables say how many percent.
  return row.from > 80_000 && row[column] < 100 ? Math.trunc((amount * row[column]) / 100) : row[column];
}

/**
 * About what a month's income costs in tax in the end. Income is taxed
 * together, whoever pays it out, but only the part from work gives credit. What
 * Försäkringskassan deducts each month may differ, often a flat 30 %.
 */
export function taxOn(work: number, benefit: number, table: TaxTable): number {
  const credit = lookUp(work, table, "col5") - lookUp(work, table, "col1");
  return Math.max(0, lookUp(work + benefit, table, "col5") - credit);
}

/** The number of the table for a rate. Half a percent goes down. */
export function tableNumber(rates: Rates, home: TaxHome): number | undefined {
  const parish = rates[home.kommun]?.find((f) => f.forsamling === home.forsamling);
  return parish && Math.ceil(Number(((home.churchTax ? parish.inkl : parish.exkl) - 0.5).toFixed(3)));
}

/** What has been read so far. Reads more when asked for something that's missing. */
export class TaxData {
  rates: Rates | undefined;
  failed = false;
  /** Goes up with every change. */
  version = 0;
  /** The year that the rates are for. */
  year = 0;
  private readonly tables = new Map<number, TaxTable>();
  private readonly loading = new Set<string>();
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The table for where someone lives, once it's here. */
  tableFor(home: TaxHome): { number?: number | undefined; table?: TaxTable | undefined } {
    const number = this.rates && home.kommun ? tableNumber(this.rates, home) : undefined;
    return number === undefined ? {} : { number, table: this.tables.get(number) };
  }

  /** Reads what these need. */
  async load(homes: TaxHome[]): Promise<void> {
    await this.once("rates", async () => {
      if (this.rates) return;
      const { year, rates } = await latestRates();
      this.year = year;
      this.rates = rates;
    });
    for (const home of homes) {
      const { number, table } = this.tableFor(home);
      if (number !== undefined && !table) {
        void this.once(`table ${number}`, async () => void this.tables.set(number, await cached(`tabell5_${this.year}_${number}`, () => readTable(this.year, number))));
      }
    }
  }

  private async once(name: string, read: () => Promise<void>): Promise<void> {
    if (this.loading.has(name)) return;
    const before = this.rates;
    this.loading.add(name);
    try {
      await read();
      if (name === "rates" && before === this.rates && !this.failed) return; // nothing new
      this.failed = false;
    } catch (err) {
      if (!(err instanceof TypeError)) console.error("tax data", err); // fetch reports being offline as a TypeError
      this.failed = true;
    } finally {
      this.loading.delete(name);
    }
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}

export const taxData = new TaxData();

async function readTable(year: number, number: number): Promise<TaxTable> {
  const rows = await tableRows({ år: `${year}`, tabellnr: `${number}` });
  const whole = (text: string | undefined, otherwise: number) => {
    const n = parseInt(text ?? "", 10);
    return Number.isNaN(n) ? otherwise : n;
  };
  const table = rows
    // There are tables for two weeks as well, 14B, next to those for a month, 30B and 30%.
    .filter((r) => !r["antal dgr"]?.startsWith("14"))
    .map((r) => ({ from: whole(r["inkomst fr.o.m."], 0), to: whole(r["inkomst t.o.m."], Number.MAX_SAFE_INTEGER), col1: whole(r["kolumn 1"], 0), col5: whole(r["kolumn 5"], 0) }))
    .sort((a, b) => a.from - b.from);
  if (table.length === 0) throw new Error(`Skatteverket has no table ${number}`);
  return table;
}
