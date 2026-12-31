// The file that the app saves of an economy: an export as pefigo writes one,
// with everything in the economy, so that pefi can import it again, into this
// economy or another, and so that whatever reads pefigo's exports reads it too.
//
// pefigo's tables have no place for a few things that pefi keeps. They are
// under `pefi` in the file, which pefigo's format doesn't have, and an import
// here reads them (convert in pefigo.ts):
//
//   - economy: the id of the economy that wrote the file. Imported there, what
//     was made there keeps its id, and the file says nothing about pefigo.
//   - rates: the exchange rates, which pefigo fetches and never stores.
//   - left_out_of_cashflows: the ids, as the file has them, of the transfers
//     that are left out of Cashflows. pefigo decides that by their names.
//   - empty: by table and column, the ids of the rows that have no number
//     where pefigo requires one, such as an investment round whose valuation
//     was never typed. The table has 0 there, which is what nothing counts as,
//     so that the row is one that pefigo can hold, and an import here has
//     nothing again.
//
// The economy's name, who takes part in it, and what was deleted aren't in the
// file.
import type { Book } from "./book.ts";
import { fileIdOf } from "./ids.ts";
import { requiredNumbers, sameDayShareChanges, toPefigo } from "./pefigo.ts";

export interface Added {
  economy: string;
  rates: { currency: string; rate: number; date: string }[];
  left_out_of_cashflows: string[];
  empty: Record<string, Record<string, string[]>>;
}

export type ExportFile = ReturnType<typeof toPefigo> & { pefi: Added };

/** An economy as a file, made at a moment, which is written to the second as pefigo writes it. */
export function exportFile(book: Book, at: number): ExportFile {
  const file = toPefigo(book, Math.floor(at / 1000) * 1000);
  const empty: Added["empty"] = {};
  for (const [table, rows] of Object.entries(file.tables)) {
    for (const column of requiredNumbers(table)) {
      const without = rows.filter((row) => row[column] === null);
      for (const row of without) row[column] = 0;
      if (without.length > 0) (empty[table] ??= {})[column] = without.map((row) => row["id"] as string);
    }
  }
  return {
    ...file,
    pefi: {
      economy: book.economy.id,
      rates: book.rate.flatMap((r) => (r.rate !== null && r.rate > 0 ? [{ currency: r.currency, rate: r.rate, date: r.date }] : [])),
      left_out_of_cashflows: book.transfer.filter((t) => t.noCashflow).map((t) => fileIdOf(book.economy.id, t.id)),
      empty,
    },
  };
}

/**
 * "pefi-vart-hem-2026-12-31.json": the economy's name and the day (YYYY-MM-DD)
 * it was saved. Of the name, the letters a to z and the digits, as not every
 * browser saves a file under another letter: å is a, and one that has no such
 * letter in it is left out.
 */
export function fileName(economy: string, date: string): string {
  const words = economy.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const name = words.join("-").slice(0, 40).replace(/-$/, "");
  return `pefi-${name || "economy"}-${date}.json`;
}

/** What someone should know before they rely on the file, in sentences. Nothing when there is nothing to say. */
export function notesOn(book: Book): string[] {
  const notes: string[] = [];
  const same = sameDayShareChanges(book);
  if (same > 0) notes.push(`${same === 1 ? "1 share change is" : `${same} share changes are`} on a day that its account has another on. pefi reads them all, and pefigo’s own database holds one a day.`);
  return notes;
}
