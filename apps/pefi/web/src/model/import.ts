// Brings what an export of pefigo holds into an economy, as edits like any
// other, so that it works offline and syncs.
//
// Every value gets the time of the export as its stamp, and the last write of
// each field wins, as always. So a later export replaces what an earlier one
// said and what was changed here before it was made. What was changed here
// after it was made stays, and an older file changes nothing that is newer.
//
// What the export says nothing about and the import assumes (`assumed` in
// pefigo.ts) is an edit of its own, from before every other: it counts only
// where nobody here has written the field, at any time.
import type { Entity, Fields, Json, Op } from "platform/sync/protocol.ts";
import type { Store } from "platform/sync/store.ts";
import { kinds, type Kind } from "./book.ts";
import { creation } from "./economy.ts";
import type { Converted } from "./pefigo.ts";
import { assumedStamp, importStamp } from "./stamps.ts";

/** What an import would do to one kind of thing. */
export interface Counts {
  /** In the file. */
  found: number;
  added: number;
  changed: number;
  removed: number;
}

/** What importing a file into an economy would do. Nothing is written until write. */
export interface Plan {
  converted: Converted;
  ops: Op[];
  kinds: Record<Kind, Counts>;
  /** Whether the economy's own settings change. */
  settings: boolean;
  /** How many values stay as they are here although the file has another: they were written after the export was made. What stays deleted counts as one. */
  kept: number;
  /** When the export was made that the economy has, if that was later than this one. */
  newer: number | undefined;
  /** Whether the export says it was made later than now, which no clock here agrees with. */
  early: boolean;
}

/** A server takes stamps from up to a minute ahead of its clock as they are. */
const AHEAD = 60_000;

/** A field that was never written has its default, and null means the same. */
const plain = (value: Json | undefined): Json => (value === undefined || value === "" || value === false ? null : value);

/**
 * Works out the edits that bring an export into its economy, and counts what
 * they do. The economy needn't be there yet: write can make it.
 *
 * The edit for an entity is always everything the export says about it, with a
 * stamp that follows from the export's time, the entity and those values. So
 * the same file gives the same edits on every device, however often, and they
 * count once. What this decides is only which of them are needed here.
 */
export function plan(store: Store, converted: Converted, now = Date.now()): Plan {
  const { economyId: scope, exportedAt } = converted;
  const known = new Map<string, Entity>();
  for (const e of store.entities()) if (e.scope === scope) known.set(e.id, e);

  const ops: Op[] = [];
  const used = new Set<string>();
  const unused = (make: (salt: number) => string): string => {
    let found = make(0);
    for (let salt = 1; used.has(found); salt++) found = make(salt);
    used.add(found);
    return found;
  };
  const saysOf = (id: string, fields: Fields): string => id + JSON.stringify(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)));
  const stamp = (id: string, fields: Fields): string => unused((salt) => importStamp(exportedAt, saysOf(id, fields), salt));
  let kept = 0;
  /** Whether the edit is needed, and whether it changes more than the time of the import. */
  const compare = (id: string, fields: Fields, at: string): { needed: boolean; changes: boolean } => {
    const now = known.get(id);
    let [needed, changes] = [false, false];
    for (const [name, value] of Object.entries(fields)) {
      if (plain(now?.fields[name]) === plain(value)) continue;
      // The time of the import is a note about the others, and no value of its own.
      const counted = name !== "importedAt";
      if (at > (now?.stamps[name] ?? "")) {
        needed = true;
        changes ||= counted;
      } else if (counted) kept++;
    }
    return { needed, changes };
  };

  const counts = Object.fromEntries(kinds.map((kind) => [kind, { found: 0, added: 0, changed: 0, removed: 0 }])) as Record<Kind, Counts>;
  const inFile = new Set<string>();
  for (const { type, id, fields: said, assumed } of converted.entities) {
    inFile.add(id);
    counts[type].found++;
    // It may have been deleted without this device knowing.
    const fields = { ...said, deleted: false };
    const at = stamp(id, fields);
    const now = known.get(id);
    // The id is taken by something else, which no export of one database does.
    if (now && now.type !== type) continue;
    const gone = now?.fields["deleted"] === true;
    // Deleted here after the export was made: it stays deleted, whatever the edit says.
    if (gone && !(at > (now.stamps["deleted"] ?? ""))) {
      kept++;
      continue;
    }
    const { needed, changes } = compare(id, fields, at);
    // Needed only where the field was never written, as every edit made here has a later stamp. What was decided here isn't counted as kept: the file doesn't say otherwise.
    const first = assumed && unused((salt) => assumedStamp(saysOf(id, assumed), salt));
    const assumes = assumed !== undefined && Object.entries(assumed).some(([name, value]) => plain(now?.fields[name]) !== plain(value) && first! > (now?.stamps[name] ?? ""));
    if (needed) ops.push({ type, id, scope, fields, stamp: at });
    if (assumes) ops.push({ type, id, scope, fields: assumed, stamp: first! });
    if (!needed && !assumes) continue;
    if (!now || gone) counts[type].added++;
    else if (changes || assumes) counts[type].changed++;
  }

  // What an earlier export brought and this one no longer has was deleted in pefigo. The economy's own export says nothing about pefigo.
  for (const e of converted.own ? [] : known.values()) {
    const importedAt = e.fields["importedAt"];
    if (e.id === scope || inFile.has(e.id) || e.fields["deleted"] === true || typeof importedAt !== "number" || importedAt >= exportedAt) continue;
    const fields = { deleted: true };
    const at = stamp(e.id, fields);
    // Not if it was changed here since the export was made.
    if (Object.values(e.stamps).some((written) => written > at)) kept++;
    else {
      ops.push({ type: e.type, id: e.id, scope, fields, stamp: at });
      (counts as Record<string, Counts | undefined>)[e.type]!.removed++;
    }
  }

  const settings = stamp(scope, converted.economy);
  const { needed, changes } = compare(scope, converted.economy, settings);
  if (needed) ops.push({ type: "economy", id: scope, scope, fields: converted.economy, stamp: settings });

  const has = known.get(scope)?.fields["importedAt"];
  return {
    converted,
    ops,
    kinds: counts,
    settings: changes,
    kept,
    newer: typeof has === "number" && has > exportedAt ? has : undefined,
    early: exportedAt > Math.round(now + store.clock.offset) + AHEAD,
  };
}

/**
 * Makes the edits of a plan, all of them or none. With a name, it first makes
 * the economy that they go into. Returns how many edits it made.
 */
export function write(store: Store, { converted, ops, early }: Plan, name?: string): number {
  if (early) throw new Error("the export is from the future");
  const all = name === undefined ? ops : [creation(converted.economyId, name), ...ops];
  store.apply(all);
  return all.length;
}
