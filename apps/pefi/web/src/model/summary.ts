// What to hold against pefigo after an import.
import { bookOf, kinds, type Book, type Kind } from "./book.ts";
import { latestInBook, sameLatest, type Latest } from "./check.ts";
import { exported, toPefigo, type Converted } from "./pefigo.ts";
import type { Row } from "platform/sync/store.ts";

export interface Summary {
  /** The rows of each of pefigo's tables: in the file, as the export script counted them if it did, and what the economy has of them now. */
  tables: { table: string; file: number; counted: number | undefined; here: number }[];
  /** The sum of every account's latest balance: as the script worked it out, or else as the file's rows give it, and what the economy has. */
  latest: { file: Latest; here: Latest };
  /** Whether every number agrees. */
  agrees: boolean;
}

/** Compares what an economy has from pefigo with the export that it came from. */
export function summarize(book: Book, converted: Converted): Summary {
  // Its own file has all of the economy, and not only what pefigo brought.
  const from = converted.own ? book : imported(book);
  const back = toPefigo(from).tables;
  const tables = exported.map((table) => ({ table, file: converted.rows[table] ?? 0, counted: converted.checks?.rows[table], here: back[table]?.length ?? 0 }));
  const latest = { file: converted.checks?.latest ?? converted.latest, here: latestInBook(from) };
  const agrees = tables.every((t) => t.file === t.here && (t.counted === undefined || t.counted === t.file)) && sameLatest(latest.file, latest.here) && sameLatest(latest.file, converted.latest);
  return { tables, latest, agrees };
}

/** The part of an economy that came from pefigo, with every balance of its accounts. */
function imported(book: Book): Book {
  const { economy } = book;
  const rows = kinds.flatMap((kind) => (book[kind] as Row<Kind>[]).filter((row) => (row as { importedAt?: number | null }).importedAt != null));
  // Without an import, the settings are this app's own.
  const settings = economy.importedAt === null ? { ...economy, currency: "", forecastSamples: null, forecastInterval: "", forecastStartDays: "" } : economy;
  return bookOf(settings, rows);
}
