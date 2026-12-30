import type { Row } from "platform/sync/store.ts";

/** What's left to do comes first, and otherwise the oldest. */
export function inOrder<T extends Pick<Row<"item">, "id" | "done" | "createdAt">>(items: T[]): T[] {
  return items.toSorted((a, b) => Number(a.done) - Number(b.done) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1));
}
