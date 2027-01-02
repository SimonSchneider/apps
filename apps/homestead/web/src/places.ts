// What's where in a property: places inside places, and the things in them.
import type { Row, Store } from "platform/sync/store.ts";

export type Place = Row<"place">;
export type Thing = Row<"thing">;
export type Fact = Row<"fact">;

export const KINDS = ["building", "room", "outdoors", ""] as const;
export type Kind = (typeof KINDS)[number];

export const kindOf = (place: Pick<Place, "kind">): Kind => (KINDS as readonly string[]).includes(place.kind) ? (place.kind as Kind) : "";

/** By name, as people look for them, and the same on every device. */
export function byName<T extends { id: string; name: string }>(rows: readonly T[], language: string): T[] {
  const compare = new Intl.Collator(language, { numeric: true, sensitivity: "base" }).compare;
  return rows.toSorted((a, b) => compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/** The oldest first, as they were written down. */
export const inOrder = <T extends { id: string; createdAt: number | null }>(rows: readonly T[]): T[] =>
  rows.toSorted((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1));

/**
 * The place that a place is in, if that's there. Two people can each put a
 * place in the other's without knowing, and then both would be in nothing that
 * leads to the top. So a place that is inside itself counts as being in none.
 */
export function parentOf(places: readonly Place[], place: Place): Place | undefined {
  const byId = new Map(places.map((p) => [p.id, p]));
  const parent = byId.get(place.inside ?? "");
  const seen = new Set<string>();
  for (let at = parent; at && !seen.has(at.id); at = byId.get(at.inside ?? "")) {
    if (at.id === place.id) return undefined;
    seen.add(at.id);
  }
  return parent;
}

/** The places right in a place, or those that are in none for null. */
export const placesIn = (places: readonly Place[], inside: string | null): Place[] => places.filter((p) => (parentOf(places, p)?.id ?? null) === inside);

/** A place and every place in it, however deep. */
export function withAllInside(places: readonly Place[], place: Place): Place[] {
  const found = [place];
  for (let i = 0; i < found.length; i++) found.push(...placesIn(places, found[i]!.id).filter((p) => !found.includes(p)));
  return found;
}

/** The places that a place is in, the outermost first, and not itself. */
export function wayTo(places: readonly Place[], place: Place): Place[] {
  const way: Place[] = [];
  for (let at = parentOf(places, place); at; at = parentOf(places, at)) way.unshift(at);
  return way;
}

/** "Main house › Hall", for where something is. */
export const pathName = (places: readonly Place[], place: Place): string => [...wayTo(places, place), place].map((p) => p.name).join(" › ");

/** The things whose place isn't there, or was never said. */
export function unplaced(places: readonly Place[], things: readonly Thing[]): Thing[] {
  const ids = new Set(places.map((p) => p.id));
  return things.filter((t) => !t.place || !ids.has(t.place));
}

/** The facts, photos and tasks of places and things, which are deleted and brought back with them. What was done stays in the log. */
export function about(store: Store, scope: string, ids: ReadonlySet<string>): { facts: Fact[]; files: Row<"file">[]; tasks: Row<"task">[] } {
  const of = (row: { about: string | null }) => ids.has(row.about ?? "");
  return { facts: store.all("fact", scope).filter(of), files: store.all("file", scope).filter(of), tasks: store.all("task", scope).filter(of) };
}

/** Everything that goes when a place is deleted: itself and every place in it, their things, their doors and windows, and what's about any of those. */
export function withAllInPlace(store: Store, place: Place): { places: Place[]; things: Thing[]; openings: Row<"opening">[] } & ReturnType<typeof about> {
  const places = withAllInside(store.all("place", place.scope), place);
  const ids = new Set(places.map((p) => p.id));
  const things = store.all("thing", place.scope).filter((thing) => ids.has(thing.place ?? ""));
  const openings = store.all("opening", place.scope).filter((opening) => ids.has(opening.place ?? ""));
  return { places, things, openings, ...about(store, place.scope, new Set([...ids, ...things.map((thing) => thing.id)])) };
}

/** Where a place may move: anywhere but into itself or something that's in it. */
export function mayHold(places: readonly Place[], moving: Place): Place[] {
  const own = new Set(withAllInside(places, moving).map((p) => p.id));
  return places.filter((p) => !own.has(p.id));
}
