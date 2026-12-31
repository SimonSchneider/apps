// Everything in one economy, as the calculations and the screens read it.
import type { Fields } from "platform/sync/protocol.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { defaults, type TypeName } from "../schema.gen.ts";

/** A type of something that's in an economy. */
export type Kind = Exclude<TypeName, "economy">;

export const kinds = Object.keys(defaults).filter((type): type is Kind => type !== "economy");

/**
 * One economy and all that's in it, by type. What was deleted is left out. Each
 * list is in the order of the ids, which is the same on every device, and for
 * what came from pefigo the order of pefigo's own ids. Don't change a Book: it
 * is shared by everyone who reads it.
 */
export type Book = { economy: Row<"economy"> } & { [K in Kind]: Row<K>[] };

/** A row as the store gives it: every field of its type, with its default if nothing was written. */
export function rowOf<T extends TypeName>(type: T, id: string, scope: string, fields: Fields): Row<T> {
  const row: Record<string, unknown> = { ...defaults[type], id, type, scope };
  for (const [name, value] of Object.entries(fields)) if (value !== null && name !== "deleted") row[name] = value;
  return row as unknown as Row<T>;
}

/** A Book of rows that are all of one economy. */
export function bookOf(economy: Row<"economy">, rows: Iterable<Row<Kind>>): Book {
  const lists = {} as Record<Kind, Row<Kind>[]>;
  for (const kind of kinds) lists[kind] = [];
  for (const row of rows) lists[row.type]?.push(row);
  for (const kind of kinds) lists[kind].sort(byId);
  return { economy, ...lists } as Book;
}

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The Book of an economy, or undefined if it isn't there (anymore). */
export function readBook(store: Store, economyId: string): Book | undefined {
  const economy = store.get("economy", economyId);
  if (!economy) return undefined;
  const lists = {} as Record<Kind, Row<Kind>[]>;
  for (const kind of kinds) lists[kind] = store.all(kind, economyId).sort(byId);
  return { economy, ...lists } as Book;
}

const built = new WeakMap<Store, { version: number; economyId: string; book: Book | undefined }>();

/** The same as readBook, built again only when something in the store has changed since. */
export function currentBook(store: Store, economyId: string): Book | undefined {
  const last = built.get(store);
  if (last && last.version === store.version && last.economyId === economyId) return last.book;
  const book = readBook(store, economyId);
  built.set(store, { version: store.version, economyId, book });
  return book;
}
