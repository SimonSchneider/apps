import { addQuantities, subtractQuantities } from "./quantities.ts";
import type { Merge, Schema } from "../schema.ts";
import type { Entity, Json, Op } from "./protocol.ts";
import { mergeTexts } from "./words.ts";

/** A value that someone wrote and that didn't make it into an entity, although nobody who wrote another one had seen it. */
export interface Lost {
  field: string;
  value: Exclude<Json, null>;
}

/**
 * Applies an edit to an entity, field by field. An edit that says what the
 * values were before is combined with what others did meanwhile, if the schema
 * says how. Otherwise the last write wins.
 *
 * The server merges with this, and devices do to show their own edits on top of
 * what the server confirmed. It returns whether anything changed, and what was
 * lost, which the server keeps.
 *
 * As long as there's a server in Go, internal/platform/store/merge.go is the
 * other implementation. internal/platform/testdata/merge.json and
 * internal/platform/testdata/conflicts.json hold cases that both must agree on.
 */
export function merge(schema: Schema, into: Pick<Entity, "type" | "fields" | "stamps">, op: Pick<Op, "fields" | "was" | "add" | "take" | "stamp">): { changed: boolean; lost: Lost[] } {
  const { type, fields, stamps } = into;
  const before = { ...fields };
  const deletedAt = stamps["deleted"] ?? "";
  const from = schema.workedOutFrom[type] ?? {};
  const merging = schema.merging[type] ?? {};
  let changed = false;
  let lost: Lost[] = [];
  const lose = (field: string, value: Json | undefined) => {
    const v = plain(value);
    if (v !== null) lost.push({ field, value: v });
  };
  const set = (name: string, value: Json, stamp: string) => {
    if (stamps[name] === stamp && same(fields[name], value)) return;
    fields[name] = value;
    stamps[name] = stamp;
    changed = true;
  };
  for (const [name, value] of Object.entries(op.fields)) {
    if (from[name] !== undefined && from[name] in op.fields) continue;
    const how = merging[name];
    const now = fields[name];
    const stamp = stamps[name] ?? "";
    const was = op.was?.[name];
    const later = op.stamp > stamp;
    // Equal totals can be two different purchases. Retries are found by their
    // stamp before merging, while two absolute edits can still agree.
    const delta = how === "amounts" && stamp !== op.stamp && (op.add?.[name] || op.take?.[name]);
    if (!how || was === undefined || !stamp || (!delta && same(now, value))) {
      if (later) set(name, value, op.stamp);
    } else if (same(now, was)) {
      set(name, value, later ? op.stamp : mergedStamp(stamp));
    } else {
      const combined = combine(schema, type, name, how, was, now, value, op, later);
      if (combined !== undefined) {
        if (!same(now, combined)) set(name, combined, mergedStamp(later ? op.stamp : stamp));
        continue;
      }
      if (later) set(name, value, op.stamp);
      // Someone who overwrites themselves means to.
      if (deviceOf(stamp) !== deviceOf(op.stamp)) lose(name, later ? now : value);
    }
  }
  for (const [name, value] of Object.entries(op.fields)) {
    const source = from[name];
    if (source === undefined || !(source in op.fields)) continue;
    if (same(fields[source], op.fields[source])) set(name, value, stamps[source]!);
    else if (!same(fields[source], before[source])) set(name, null, stamps[source]!);
  }

  if (!schema.partOf[type] || deviceOf(deletedAt) === deviceOf(op.stamp)) return { changed, lost };
  const mergeable = Object.entries(op.was ?? {}).filter(([name]) => merging[name]);
  if ("deleted" in op.fields) {
    // What others changed before this, unknown to whoever deletes it.
    if (before["deleted"] !== true && fields["deleted"] === true) for (const [name, was] of mergeable) if (!same(fields[name], was)) lose(name, fields[name]);
  } else if (before["deleted"] === true) {
    lost = []; // what's in the entity can't be seen either
    for (const [name] of mergeable) lose(name, op.fields[name]);
  }
  return { changed, lost };
}

/** Makes one value of two changes, or returns undefined if it can't. */
function combine(schema: Schema, type: string, name: string, how: Merge, was: Json, now: Json | undefined, value: Json, op: Pick<Op, "add" | "take">, later: boolean): string | undefined {
  const text = (v: Json | undefined) => (typeof v === "string" ? v : "");
  const longest = schema.maxLength[type]?.[name] ?? 0;
  let out: string | undefined;
  if (how === "words" || how === "prose") {
    const [first, second] = later ? [now, value] : [value, now];
    out = mergeTexts(text(was), text(first), text(second), how === "prose");
  } else if (how === "amounts") {
    const [added, taken] = [text(op.add?.[name]), text(op.take?.[name])];
    if (added || taken) out = subtractQuantities(addQuantities(text(now), added, longest), taken);
  }
  return out !== undefined && out.length <= longest ? out : undefined;
}

/** A field that was never written has its default, and null means the same. */
const same = (a: Json | undefined, b: Json | undefined) => plain(a) === plain(b);
const plain = (v: Json | undefined) => (v === undefined || v === "" || v === false ? null : v);

const deviceOf = (stamp: string) => stamp.slice(17);

/** For a value that's nobody's own. */
const mergedStamp = (stamp: string) => `${stamp.slice(0, 17)}merged00`;
