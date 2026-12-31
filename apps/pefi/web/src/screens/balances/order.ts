// The order of accounts and their types on a screen, and the groups they are shown in.
import type { Row } from "platform/sync/store.ts";
import type { Book } from "../../model/book.ts";
import { type Paint, paint, painted } from "../../ui/charts/colors.ts";
import { paintOf } from "../../ui/fields/palette.ts";
import { UNCATEGORIZED } from "../../ui/fields/said.ts";

/** pefigo's color of the accounts without an Account Type. */
export const UNCATEGORIZED_COLOR = "#999999";

/** pefigo's order of every list with names: by name as the database compares text, capitals first, and then by id. */
export function byName<T extends { name: string; id: string }>(a: T, b: T): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The accounts of one Account Type, or those without one. */
export interface Group {
  /** The type's id, or "" for the accounts without a type. */
  id: string;
  name: string;
  /** The type's color, as every screen has it (`paintOf`), or pefigo's grey for the accounts without a type. */
  paint: Paint;
  accounts: Row<"account">[];
}

/** The Account Types in their order. */
export function typesOf(book: Book): Row<"accountType">[] {
  return [...book.accountType].sort(byName);
}

/**
 * Accounts by Account Type, in the types' order, and by name within one. The
 * accounts without a type, or with one that is gone, come last. A type without
 * any of these accounts is left out.
 */
export function groupsOf(book: Book, accounts: readonly Row<"account">[] = book.account): Group[] {
  const types = typesOf(book);
  const groups = new Map<string, Group>(types.map((type) => [type.id, { id: type.id, name: type.name, paint: paintOf(book.accountType, type), accounts: [] }]));
  const without: Group = { id: "", name: UNCATEGORIZED, paint: paint(0, UNCATEGORIZED_COLOR), accounts: [] };
  for (const account of [...accounts].sort(byName)) (groups.get(account.accountType ?? "") ?? without).accounts.push(account);
  return [...groups.values(), without].filter((group) => group.accounts.length > 0);
}

/** The class and the color of a group's swatch. */
export function swatchOf(group: Pick<Group, "paint">): { class: string; style: Record<string, string> } {
  return painted(group.paint, "swatch");
}

/** The accounts that take balances: all but the Startup Share accounts, whose value follows from their rounds. */
export function withBalances(book: Book): Row<"account">[] {
  return book.account.filter((account) => !account.startup);
}

/** The ids of the Events that aren't planned. Their accounts aren't in pefigo's Baseline: no forecast and no budget has them. */
export function unplannedEvents(book: Book): Set<string> {
  return new Set(book.event.filter((event) => event.unplanned).map((event) => event.id));
}
