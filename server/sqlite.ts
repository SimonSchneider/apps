// A database in a file, where the runtime has SQLite itself.
import { DatabaseSync } from "node:sqlite";
import type { Database, Row, Value } from "./database.ts";

export function openFile(file: string): Database {
  const db = new DatabaseSync(file);
  // Waiting for the disk only at checkpoints can't damage the file, and only a
  // power cut can lose the last edits, which devices then send again.
  db.exec("PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON");
  const known = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  const all = <T = Row>(sql: string, ...values: Value[]): T[] => {
    let statement = known.get(sql);
    if (!statement) known.set(sql, (statement = db.prepare(sql)));
    return statement.all(...values.map((v) => (typeof v === "boolean" ? Number(v) : v))) as T[];
  };
  return {
    all,
    script: (sql) => db.exec(sql),
    transaction(f) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = f();
        db.exec("COMMIT");
        return result;
      } catch (err) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw err;
      }
    },
    get version() {
      return all<{ user_version: number }>("PRAGMA user_version")[0]!.user_version;
    },
    set version(version: number) {
      db.exec(`PRAGMA user_version = ${version}`);
    },
  };
}
