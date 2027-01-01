// What the server needs of SQLite. Every place that it runs in has one that
// answers right away: a Durable Object's own, or the runtime's. So a
// transaction is a function without any waiting in it, and nothing else can
// happen meanwhile.

export type Value = string | number | boolean | null | Uint8Array;
export type Row = Record<string, string | number | null | Uint8Array>;

export interface Database {
  /** Runs one statement, and returns its rows. */
  all<T = Row>(sql: string, ...values: Value[]): T[];
  /** Runs any number of statements. */
  script(sql: string): void;
  /** What f does counts only if it doesn't throw. Transactions can't be nested. */
  transaction<T>(f: () => T): T;
  /** How many of the app's migrations have run. */
  version: number;
}

/** The first row, if there is one. */
export const first = <T = Row>(db: Database, sql: string, ...values: Value[]): T | undefined => db.all<T>(sql, ...values)[0];

/** Runs a statement, and returns how many rows it changed. */
export function change(db: Database, sql: string, ...values: Value[]): number {
  db.all(sql, ...values);
  return first<{ n: number }>(db, "SELECT changes() AS n")!.n;
}

export interface Migration {
  name: string;
  sql: string;
}

/** Runs the migrations that the database hasn't had yet, and makes the tables that the shared code looks after by itself. */
export function migrate(db: Database, migrations: Migration[], own: string): void {
  db.transaction(() => {
    const { version } = db;
    if (version > migrations.length) throw new Error(`database version ${version} is newer than this program's ${migrations.length}`);
    for (const { name, sql } of migrations.slice(version)) {
      try {
        if (sql.replace(/^\s*--.*$/gm, "").trim()) db.script(sql);
      } catch (err) {
        throw new Error(`${name}: ${err instanceof Error ? err.message : err}`, { cause: err });
      }
    }
    if (version < migrations.length) db.version = migrations.length;
    db.script(own);
  });
}
