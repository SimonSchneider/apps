// What was last read from each website, by chain and branch. An empty branch
// stands for the chain's list of branches.
import { first } from "../../../../server/database.ts";
import type { Store } from "../../../../server/store.ts";

export interface Feed<T> {
  /** Undefined until it was read successfully. */
  data: T | undefined;
  /** In milliseconds, and 0 for never. */
  fetchedAt: number;
  /** 0 unless the last attempt failed. */
  retryAt: number;
}

export function readFeed<T>({ db }: Store, chain: string, branch: string): Feed<T> {
  const row = first<{ data: string | null; fetched_at: number | null; retry_at: number | null }>(db, "SELECT data, fetched_at, retry_at FROM feeds WHERE chain = ? AND branch = ?", chain, branch);
  return { data: row?.data ? JSON.parse(row.data) : undefined, fetchedAt: row?.fetched_at ?? 0, retryAt: row?.retry_at ?? 0 };
}

export function saveFeed({ db }: Store, chain: string, branch: string, data: unknown, now: number): void {
  db.all(
    `INSERT INTO feeds (chain, branch, data, fetched_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (chain, branch) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at, retry_at = NULL`,
    chain, branch, JSON.stringify(data), now,
  );
}

/** Notes a failed attempt, keeping what was read before. */
export function failFeed({ db }: Store, chain: string, branch: string, retryAt: number): void {
  db.all("INSERT INTO feeds (chain, branch, retry_at) VALUES (?, ?, ?) ON CONFLICT (chain, branch) DO UPDATE SET retry_at = excluded.retry_at", chain, branch, retryAt);
}

/** The branches of a chain that anyone's list uses. The ids come from users and may not exist. */
export const chosenBranches = ({ db }: Store, chain: string): string[] =>
  db.all<{ branch: string }>(
    `SELECT DISTINCT e.fields ->> 'branch' AS branch
     FROM entities e JOIN scopes s ON s.id = e.scope_id AND s.deleted_at IS NULL
     WHERE e.type = 'shop' AND NOT e.deleted AND e.fields ->> 'chain' = ? AND branch <> ''
     ORDER BY branch`,
    chain,
  ).map((row) => row.branch);
