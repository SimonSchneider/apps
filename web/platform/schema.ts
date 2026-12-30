// What the shared code knows about an app's data. `make generate` writes the
// app's types to its schema.gen.ts, which adds them to the interfaces here.
import type { Fields } from "./sync/protocol.ts";

/** The app's synced types and their fields. */
export interface Types {}
export type TypeName = keyof Types;

/** The names of the types that can be shared. */
export interface RootTypes {}
export type RootTypeName = keyof RootTypes & TypeName;

/** How two changes to a field are combined. For all others the last one wins. */
export type Merge = "words" | "prose" | "amounts" | "keep";

type PerField<T> = Partial<Record<string, Partial<Record<string, T>>>>;

/** All of schema.gen.ts. */
export interface Schema {
  defaults: Record<string, Fields>;
  maxLength: PerField<number>;
  merging: PerField<Merge>;
  workedOutFrom: PerField<string>;
  partOf: Partial<Record<string, string>>;
}

/** What tells one app's data from another's. */
export interface AppData {
  /** What the names of databases and locks start with. Never change it, as the data on people's devices is under it. */
  name: string;
  /** Of the on-device database. It can't go down. */
  version: number;
  schema: Schema;
}
