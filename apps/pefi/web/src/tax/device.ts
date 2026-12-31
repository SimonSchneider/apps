/**
 * Skatteverket's answers on this device. They're public and the same for
 * everyone, so they aren't synced: every device fetches what its calculations
 * ask for and keeps it, in a database of its own that outlives signing out. A
 * table has some 570 rows, and a household needs one for every year and home
 * of its salaries, which is more than fits next to everything else in
 * localStorage.
 *
 * A table or a rate that Skatteverket has is kept for good, as pefigo keeps
 * it. That it has none is forgotten after a day, until the year is over.
 */
import { rateRows, tableRows, type Row } from "platform/swe/skatteverket.ts";
import { finished, result } from "platform/sync/storage.ts";
import { taxTableNumber } from "../calc/tax.ts";
import { questionKey, rateKey, tableKey, type TaxAnswers, type TaxQuestion } from "./answers.ts";

const DATABASE = "skatteverket";
const DAY_MS = 24 * 3600_000;
/** After a request failed, as when offline, nothing is asked for this long. */
const RETRY_MS = 60_000;
/** What the calculations read of a table's row. The other five columns are for other kinds of income. */
const COLUMNS = ["antal dgr", "inkomst fr.o.m.", "inkomst t.o.m.", "kolumn 1"];

/** An answer as it's kept: when it was read, the year it's about, and the row of rates or the table's rows. */
interface Kept<T> {
  read: number;
  year: number;
  answer: T;
}

export class TaxTables {
  /** Goes up whenever there are new answers. */
  version = 0;
  /** Whether Skatteverket couldn't be reached the last time. */
  failed = false;
  /** Settles once what the device had is read. */
  readonly opened: Promise<void>;
  private current: TaxAnswers = { rates: {}, tables: {} };
  private db: IDBDatabase | undefined;
  private failedAt = -Infinity;
  /** Asked for, and not here yet. */
  private readonly wanted = new Map<string, TaxQuestion>();
  private readonly reading = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
    this.opened = this.open().catch((err) => console.error("tax tables", err)); // it works without, for as long as the page is open
  }

  /** Tells when there are new answers, and when `failed` changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** What's here now, for `taxDataFrom`. It's another object whenever something was added. */
  answers(): TaxAnswers {
    return this.current;
  }

  /**
   * Fetches what a calculation missed, and with a home's tax rate its table
   * too. It returns at once: `version` goes up when answers have come, and the
   * promise is for those who'd rather wait. Offline it does nothing, and asks
   * again when `retry` is called or the same is wanted a minute later.
   */
  want(questions: readonly TaxQuestion[]): Promise<void> {
    for (const question of questions) this.wanted.set(questionKey(question), question);
    return this.fetch();
  }

  /** Asks again for what's still missing, as when the device is online again. */
  retry(): Promise<void> {
    this.failedAt = -Infinity;
    return this.fetch();
  }

  private async open(): Promise<void> {
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore("rates");
      opening.result.createObjectStore("tables");
    };
    const db = await result(opening);
    db.onversionchange = () => db.close();
    this.db = db;
    const tx = db.transaction(["rates", "tables"]);
    const all = async <T extends Row | null | Row[]>(name: string) => {
      const store = tx.objectStore(name);
      const [keys, values] = await Promise.all([result(store.getAllKeys()), result<Kept<T>[]>(store.getAll())]);
      return Object.fromEntries(keys.flatMap((key, i) => (this.outdated(values[i]!) ? [] : [[String(key), values[i]!.answer]])));
    };
    const [rates, tables] = await Promise.all([all<Row | null>("rates"), all<Row[]>("tables")]);
    if (Object.keys(rates).length + Object.keys(tables).length === 0) return;
    this.current = { rates, tables };
    this.changed();
  }

  /** Whether it says that Skatteverket has nothing, which may no longer be so. */
  private outdated({ read, year, answer }: Kept<Row | null | Row[]>): boolean {
    const nothing = answer === null || (Array.isArray(answer) && answer.length === 0);
    return nothing && read < new Date(year + 1, 0, 1).getTime() && this.now() - read > DAY_MS;
  }

  private async fetch(): Promise<void> {
    await this.opened;
    if (this.now() - this.failedAt < RETRY_MS) return;
    const before = this.current;
    const failed = this.failed;
    const answered = await Promise.all([...this.wanted.values()].map((question) => this.answer(question)));
    if (answered.includes(false)) this.failed = true;
    else if (answered.includes(true)) this.failed = false;
    if (before !== this.current) this.changed();
    else if (failed !== this.failed) this.tell();
  }

  /** Asks Skatteverket, unless the answer is here or on its way. Returns whether it answered, if it was asked. */
  private async answer(question: TaxQuestion): Promise<boolean | undefined> {
    const key = questionKey(question);
    const { year } = question;
    const here = "table" in question ? tableKey(question.table, year) in this.current.tables : rateKey(question.home, year) in this.current.rates;
    if (here) return void this.wanted.delete(key);
    if (this.reading.has(key)) return undefined;
    this.reading.add(key);
    try {
      if ("table" in question) {
        await this.keep("tables", tableKey(question.table, year), year, await monthRows(question.table, year));
        this.wanted.delete(key);
        return true;
      }
      const { kommun, forsamling, churchMember } = question.home;
      // pefigo asks the same, and takes the first row of the answer.
      const row = (await rateRows({ kommun, församling: forsamling, år: `${year}` }))[0] ?? null;
      await this.keep("rates", rateKey(question.home, year), year, row);
      this.wanted.delete(key);
      const number = numberOf(row, churchMember);
      if (number === undefined) return true;
      const table = { table: number, year };
      this.wanted.set(questionKey(table), table);
      return (await this.answer(table)) ?? true;
    } catch (err) {
      if (!(err instanceof TypeError)) console.error("tax tables", err); // fetch reports being offline as a TypeError
      this.failedAt = this.now();
      return false;
    } finally {
      this.reading.delete(key);
    }
  }

  private async keep(store: "rates" | "tables", key: string, year: number, answer: Row | null | Row[]): Promise<void> {
    this.current = { ...this.current, [store]: { ...this.current[store], [key]: answer } };
    if (!this.db) return;
    try {
      const tx = this.db.transaction(store, "readwrite");
      tx.objectStore(store).put({ read: this.now(), year, answer } satisfies Kept<typeof answer>, key);
      await finished(tx);
    } catch (err) {
      console.error("tax tables", err); // no space left, perhaps: it's here until the page closes
    }
  }

  private changed(): void {
    this.version++;
    this.tell();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** The month's rows of a table, asked for as pefigo does: the amounts, then the percentages. */
async function monthRows(number: number, year: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (const days of ["30B", "30%"]) {
    for (const row of await tableRows({ tabellnr: `${number}`, år: `${year}`, "antal dgr": days })) {
      rows.push(Object.fromEntries(COLUMNS.flatMap((column) => (column in row ? [[column, row[column]!]] : []))));
    }
  }
  return rows;
}

/** The number of the table that goes with a row of rates, if it has one. */
function numberOf(row: Row | null, churchMember: boolean): number | undefined {
  try {
    return row ? taxTableNumber(row, churchMember) : undefined;
  } catch {
    return undefined; // the calculation says what's wrong with the row
  }
}

/** The app's own. It asks again for what's missing when the device comes online. */
export const taxTables = new TaxTables();
if (typeof addEventListener === "function") addEventListener("online", () => void taxTables.retry());
