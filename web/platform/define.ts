// How an app declares its synced types, once, for the server and the web app:
//
//   const declared = define({
//     book: { root: true, fields: { name: text(100) } },
//     recipe: { fields: { title: text(200, { merge: "words" }), servings: number() } },
//   });
//
// Fields and types may be added freely, but never renamed, removed or given
// another kind: devices can hold old edits. Every field may also be null, which
// means "back to the default".
import type { Merge, Schema } from "./schema.ts";
import type { Json } from "./sync/protocol.ts";

export type Kind = "string" | "number" | "bool" | "ref";

interface More {
  /** What happens if two people change the value without knowing of each other's change. Otherwise the last one wins. */
  merge?: Merge;
  /** The field that this one is worked out from. The two are always written together. */
  from?: string;
}

export interface Field<T extends Json = Json> extends More {
  kind: Kind;
  /** The value of a field that was never written. */
  default: T;
  /** The longest text it takes, in UTF-16 units. */
  max: number;
}

const LONGEST = 500;

export const text = (max = LONGEST, more: More = {}): Field<string> => ({ kind: "string", default: "", max, ...more });
export const number = (more: More = {}): Field<number | null> => ({ kind: "number", default: null, max: LONGEST, ...more });
export const bool = (more: More = {}): Field<boolean> => ({ kind: "bool", default: false, max: LONGEST, ...more });
/** The id of another entity. */
export const ref = (more: More = {}): Field<string | null> => ({ kind: "ref", default: null, max: LONGEST, ...more });

/**
 * A type of entity. They live in a scope, the unit of sharing. One with `root`
 * makes its own scope. All others belong to the one named when they're created,
 * and never move.
 */
export interface Declared {
  root?: boolean;
  /** The field with the entity that this is a line of. If someone deletes a line that someone else changes, the change is kept as an "overwritten". */
  partOf?: string;
  fields: Record<string, Field>;
}

export type TypesOf<D extends Record<string, Declared>> = { [T in keyof D]: { -readonly [F in keyof D[T]["fields"]]: D[T]["fields"][F]["default"] } };
export type RootsOf<D extends Record<string, Declared>> = { [T in keyof D as D[T] extends { root: true } ? T : never]: true };

/** Everything that the shared code wants to know about the types. */
export interface Declaration<D extends Record<string, Declared>> extends Schema {
  declared: D;
  defaults: TypesOf<D>;
  /** Longest value the server accepts, for use as an input's maxLength. */
  maxLength: { [T in keyof D]: { [F in keyof D[T]["fields"] as D[T]["fields"][F]["default"] extends string ? F : never]: number } };
}

const RESERVED = ["deleted", "id", "scope", "type"];

export function define<const D extends Record<string, Declared>>(declared: D): Declaration<D> {
  const schema: Schema = { defaults: {}, maxLength: {}, merging: {}, workedOutFrom: {}, partOf: {} };
  for (const [type, { fields, partOf }] of Object.entries<Declared>(declared)) {
    const all = Object.entries(fields);
    for (const [name, { from }] of all) {
      if (RESERVED.includes(name)) throw new Error(`${type}.${name} is reserved`);
      if (from !== undefined && !(from in fields)) throw new Error(`${type}.${name} is from ${from}, which isn't there`);
    }
    if (partOf !== undefined && fields[partOf]?.kind !== "ref") throw new Error(`${type} is part of ${partOf}, which isn't a reference`);
    const pick = <T>(of: (f: Field) => T | undefined) => Object.fromEntries(all.flatMap(([name, f]) => (of(f) === undefined ? [] : [[name, of(f)!]])));
    schema.defaults[type] = pick((f) => f.default);
    schema.maxLength[type] = pick((f) => (f.kind === "string" ? f.max : undefined));
    const [merging, from] = [pick((f) => f.merge), pick((f) => f.from)];
    if (Object.keys(merging).length > 0) schema.merging[type] = merging;
    if (Object.keys(from).length > 0) schema.workedOutFrom[type] = from;
    if (partOf !== undefined) schema.partOf[type] = partOf;
  }
  return { ...schema, declared } as Declaration<D>;
}
